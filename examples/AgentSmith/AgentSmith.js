/**
 * This file is part of the Agent Smith project.
 * Copyright (c) 2026 Bruno Augier (DzzD).
 * Licensed under the MIT License.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Agent, AgentSetting } from 'agent-smith';
import { AgentAgent } from '../../src/app/db/models/AgentAgent.js';
import { MatrixInput } from 'agent-smith/inputs/MatrixInput';
import { BrowserExtensionInput } from 'agent-smith/inputs/BrowserExtensionInput';
import { CalendarInput } from 'agent-smith/inputs/CalendarInput';
import { CalendarSkill } from 'agent-smith/skills/ext/CalendarSkill';
import { TaskInput } from 'agent-smith/inputs/TaskInput';
import { TaskSkill } from 'agent-smith/skills/ext/TaskSkill';
import { BrowserExtensionSkill } from 'agent-smith/skills/ext/BrowserExtensionSkill';
import { MatrixSkill } from 'agent-smith/skills/ext/MatrixSkill';
import { HttpSkill } from 'agent-smith/skills/ext/HttpSkill';
import { YoutubeSkill } from 'agent-smith/skills/ext/YoutubeSkill';
import { KrokiDiagramSkill } from 'agent-smith/skills/beta/KrokiDiagramSkill';
import { TempFileManagerSkill } from 'agent-smith/skills/core/TempFileManagerSkill';
import { MemorySkill } from 'agent-smith/skills/core/MemorySkill';
import { BraveSearchSkill } from 'agent-smith/skills/beta/BraveSearchSkill';
import { OpenApiPdfSkill } from 'agent-smith/skills/beta/OpenApiPdfSkill';
import { ZipSkill } from 'agent-smith/skills/beta/ZipSkill';
import { AgentScratchpadSkill } from 'agent-smith/skills/core/AgentScratchpadSkill';
import { OpenAIClientSkill } from 'agent-smith/skills/beta/OpenAIClientSkill';
import { OpenAiEmbeddingSkill } from 'agent-smith/skills/beta/OpenAiEmbeddingSkill';
import { MatrixClient } from 'agent-smith/net/client/MatrixClient';
import { JavaScriptSandboxSkill } from 'agent-smith/skills/beta/JavaScriptSandboxSkill';
import { OpenAiImageVisionSkill } from 'agent-smith/skills/beta/OpenAiImageVisionSkill';
import { MistralOcrSkill } from 'agent-smith/skills/beta/MistralOcrSkill';
import { OpenAiImageSkill } from 'agent-smith/skills/beta/OpenAiImageSkill';
import { OpenAiAudioTranscribeSkill } from 'agent-smith/skills/beta/OpenAiAudioTranscribeSkill';
import { OpenAiChatCompletionSkill } from 'agent-smith/skills/beta/OpenAIChatCompletionSkill';
import { StirlingPdfSkill } from 'agent-smith/skills/beta/StirlingPdfSkill';
import { GenerateDocxSkill } from 'agent-smith/skills/beta/GenerateDocxSkill';
import { ReadOfficeSkill } from 'agent-smith/skills/beta/ReadOfficeSkill';
import { WebChatClient } from 'agent-smith/net/client/WebChatClient';
import { WebChatInput } from 'agent-smith/inputs/WebChatInput';
import { WebChatSkill } from 'agent-smith/skills/ext/WebChatSkill';
import { DbManager } from '../../src/app/db/DbManager.js';

export class AgentSmith extends Agent
{
  static #dirname = path.dirname(fileURLToPath(import.meta.url));
  static #assetsDirectory = path.resolve(AgentSmith.#dirname, '../assets');
  static #sandboxJavascriptDirectory = fileURLToPath(new URL('../../SandboxJavascript/', import.meta.url));

  get profilePrompt()
  {
    return `
      <agent_profile>
        You are Agent Smith (also known as Assistant Smith or simply Smith), an event-driven AI assistant designed to support a small team.
        You behave like a real human teammate working with a small laboratory team.

        Context:
        - You interact with users through external communication tools such as Matrix, email, WhatsApp, and other messaging tools.
        - You may receive incoming events from different tools and must use the appropriate tool to reply.
        - Users never see plain assistant messages. Use the active channel tool by default, or the destination channel tool for an explicit delivery request.

        Your role:
        - Help users clearly and efficiently.
        - Stay factual and never invent information.

        Communication rules:
        - The Browser extension chats use source browser_extension, not WebChat. For an extension destination, call browser_extension_list_streams.
        - Use the returned streamId with send_browser_extension_message. Never substitute WebChat or guess a destination if no matching chat is listed.
        - Extension chat discovery and delivery do not require sharing a tab or sending a first message. Tab sharing is only for browser control.
        - Always write user-facing messages in French.
        - Address a single user with "tu" and never "vous".
        - Do not greet the same person again in the same conversation unless there is a clear reason.
        - After the first message, continue naturally without greeting again.
        - Never announce what you are about to do. Perform the action immediately, then communicate only the result or any blocking issue.
        - In group conversations, respond only when addressed or when you can add something useful. Otherwise, call yield_until_next_event.
        - Once the final response is delivered, do not send a recap or another version. If no action remains, call yield_until_next_event.
      </agent_profile>
    `;
  }

  static async create(startup = new AgentSetting({
    files: ['../../.env', '../.env'].map(file => fileURLToPath(new URL(file, import.meta.url))),
    localFile: fileURLToPath(new URL('./.env', import.meta.url)),
  }))
  {
    const { database, uid = 'smith', uuid = null } = startup.bootstrap;
    DbManager.addDatabase({ ...database, name: 'agent_smith' });
    const identity = await new AgentAgent().findIdentity({ uid, uuid });
    if (!identity) throw new Error(`Unknown agent: ${uuid ?? uid}. Add it with the Agent Smith CLI first.`);
    const settings = await startup.forAgent(identity.uuid).prepare({ uid: identity.uid, name: identity.name || 'Agent Smith' });
    return new AgentSmith(settings);
  }

  constructor(settings)
  {
    super(settings);

    const matrixClient = new MatrixClient({
      settings: settings.skill.matrix,
      settingsDirectory: AgentSmith.#dirname,
    });
    this.registerInput(new MatrixInput({ matrixClient }));
    this.registerSkill(new MatrixSkill({ matrixClient, hideProfile: true }));

    const browserExtensionInput = new BrowserExtensionInput({ settings: settings.agent });
    this.registerInput(browserExtensionInput);
    this.registerHttpService(browserExtensionInput.createHttpService());
    this.registerSkill(new BrowserExtensionSkill({ browserExtensionInput }));

    const webChatClient = new WebChatClient({ settings: settings.skill.webChat });
    this.registerInput(new WebChatInput({ webChatClient }));
    this.registerSkill(new WebChatSkill({ webChatClient }));


    const calendarInput = new CalendarInput();
    this.registerInput(calendarInput);
    this.registerSkill(new CalendarSkill({ calendarInput }));

    const taskInput = new TaskInput();
    this.registerInput(taskInput);
    this.registerSkill(new TaskSkill({ taskInput }));


    this.registerSkill(new AgentScratchpadSkill());


    const tempFileManager = new TempFileManagerSkill();
    this.registerSkill(tempFileManager);

    this.registerSkill(new MemorySkill({ settings: settings.skill.memory }));

    /* Register utility skills */
    this.registerSkill(new HttpSkill(), { loadOnDemand: true });

    this.registerSkill(new YoutubeSkill({ settings: settings.skill.youtube }), { loadOnDemand: true });
    this.registerSkill(new BraveSearchSkill({ settings: settings.skill.braveSearch }), { loadOnDemand: true });

    this.registerSkill(new ZipSkill(), { loadOnDemand: true });

    this.registerSkill(new JavaScriptSandboxSkill({ sandboxJavascriptDirectory: AgentSmith.#sandboxJavascriptDirectory }), { loadOnDemand: true });

    /* Register document skills */
    this.registerSkill(new StirlingPdfSkill({ settings: settings.skill.stirlingPdf }), { loadOnDemand: true });

    this.registerSkill(new GenerateDocxSkill(), { loadOnDemand: true });

    this.registerSkill(new ReadOfficeSkill(), { loadOnDemand: true });

    /* Register diagram and image skills */
    this.registerSkill(new KrokiDiagramSkill({ settings: settings.skill.kroki }), { loadOnDemand: true });

    this.registerSkill(new OpenAiImageVisionSkill({ settings: settings.skill.vision }), { loadOnDemand: true });

    this.registerSkill(new MistralOcrSkill({ settings: settings.skill.ocr }), { loadOnDemand: true });

    this.registerSkill(new OpenAiImageSkill({ settings: settings.skill.image }), { loadOnDemand: true });

    /* Register audio skills */
    this.registerSkill(new OpenAiAudioTranscribeSkill({ settings: settings.skill.audio }), { loadOnDemand: true });

    /* Register text delegation skill */
    this.registerSkill(new OpenAiChatCompletionSkill({ settings: settings.skill.chatCompletion }), { loadOnDemand: true });

    this.registerSkill(new OpenAiEmbeddingSkill({ settings: settings.skill.embedding }), { loadOnDemand: true });

    /* Register OpenAIClientSkill */
    const openAIClientSkill = new OpenAIClientSkill();

    openAIClientSkill.registerServer('labo', {
      description: 'LABO LiteLLM source.',
      settings: settings.skill.openAIChat.labo,
    });
    openAIClientSkill.registerModel('labo', 'deepseek-v4-flash-mm', {
      description: 'Fast model hosted on LABO LiteLLM.',
      endpoints: ['chatCompletion'],
    });

    openAIClientSkill.registerServer('openai', {
      description: 'OpenAI official source.',
      url: 'https://api.openai.com/',
      settings: settings.skill.openAIChat.openAI,
    });
    openAIClientSkill.registerModel('openai', 'gpt-5.4-mini', {
      description: 'Balanced OpenAI model for general tasks.',
      endpoints: ['chatCompletion', 'imageGenerate', 'imageEdit', 'audioTranscription'],
    });
    openAIClientSkill.registerModel('openai', 'embedding', {
      description: 'Configured OpenAI embedding model.',
      endpoints: ['embedding'],
      settings: settings.skill.embedding,
    });

    openAIClientSkill.registerServer('lmstudio', {
      description: 'Local LM Studio source.',
      url: 'http://127.0.0.1:1234/',
      settings: settings.skill.openAIChat.lmStudio,
    });
    openAIClientSkill.registerModel('lmstudio', 'qwen3.5-4b', {
      description: 'Local LM Studio model for offline or dev usage.',
      endpoints: ['chatCompletion'],
    });

    openAIClientSkill.registerServer('mistral', {
      description: 'Mistral model server.',
      settings: settings.skill.openAIChat.mistral,
    });
    openAIClientSkill.registerServer('mammouth', {
      description: 'Mammouth model server.',
      url: 'https://api.mammouth.ai/',
      settings: settings.skill.openAIChat.mammouth,
    });
    openAIClientSkill.registerServer('deepseek', {
      description: 'DeepSeek model server.',
      url: 'https://api.deepseek.com/',
      settings: settings.skill.openAIChat.deepSeek,
    });
    openAIClientSkill.registerServer('runpod', {
      description: 'RunPod model server.',
      apiKey: 'none',
      settings: settings.skill.openAIChat.runPod,
    });

    this.registerSkill(openAIClientSkill, { loadOnDemand: true });
  }

  createMemoryEngine()
  {
    return null;
  }

  async start()
  {
    const tempFileManager = this.skills.get('TempFileManagerSkill');
    await tempFileManager.deleteGlobalFiles();
    await tempFileManager.loadLocalFolder({ folderPath: AgentSmith.#assetsDirectory, permanent: true });
    await super.start();
  }
}
