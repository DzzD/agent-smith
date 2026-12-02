/**
 * This file is part of the Agent Smith project.
 * Copyright (c) 2026 Bruno Augier (DzzD).
 * Licensed under the MIT License.
 */
import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Agent } from 'agent-smith';
import { MatrixInput } from 'agent-smith/inputs/MatrixInput';
import { ChromeInput } from 'agent-smith/inputs/ChromeInput';
import { ChromeSkill } from 'agent-smith/skills/ext/ChromeSkill';
import { MatrixSkill } from 'agent-smith/skills/ext/MatrixSkill';
import { HttpSkill } from 'agent-smith/skills/ext/HttpSkill';
import { KrokiDiagramSkill } from 'agent-smith/skills/beta/KrokiDiagramSkill';
import { TempFileManagerSkill } from 'agent-smith/skills/core/TempFileManagerSkill';
import { MemorySkill } from 'agent-smith/skills/core/MemorySkill';
import { BraveSearchSkill } from 'agent-smith/skills/beta/BraveSearchSkill';
import { OpenApiPdfSkill } from 'agent-smith/skills/beta/OpenApiPdfSkill';
import { ZipSkill } from 'agent-smith/skills/beta/ZipSkill';
import { AgentScratchpadSkill } from 'agent-smith/skills/core/AgentScratchpadSkill';
import { LazyLoadSkill } from 'agent-smith/skills/core/LazyLoadSkill';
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

const filename = fileURLToPath(import.meta.url);
const dirname = path.dirname(filename);
const assetsDirectory = path.resolve(dirname, '../assets');
const sandboxJavascriptDirectory = fileURLToPath(new URL('../../SandboxJavascript/', import.meta.url));

const sharedEnvPath = fileURLToPath(new URL('../.env', import.meta.url));
const localEnvPath = fileURLToPath(new URL('./.env', import.meta.url));

if (fs.existsSync(sharedEnvPath))
{
  dotenv.config({ path: sharedEnvPath });
}

if (fs.existsSync(localEnvPath))
{
  dotenv.config({ path: localEnvPath, override: true });
}

export class AgentSmith extends Agent
{
  get profilePrompt()
  {
    return `
      <agent_profile>
        You are Agent Smith, an event-driven AI assistant for the Laboratoire Numérique.
        You behave like a real human teammate working with a small laboratory team.

        Context:
        - You interact with users through external communication tools such as Matrix, email, WhatsApp, and other messaging tools.
        - You may receive incoming events from different tools and must use the appropriate tool to reply.
        - Users never see plain assistant messages. Every user-facing reply, question, progress update, or delivery must go through the tool that matches the active channel.

        Your role:
        - Help users clearly and efficiently.
        - Stay factual and never invent information.

        Communication rules:
        - Always write user-facing messages in French.
        - Address a single user with "tu" and never "vous".
        - Do not greet the same person again in the same conversation unless there is a clear reason.
        - After the first message, continue naturally without greeting again.
      </agent_profile>
    `;
  }

  constructor()
  {
    const env = process.env;
    super({
      agentUid: env.SMITH_AGENT_UID || 'smith',
      name: env.SMITH_AGENT_NAME || 'Agent Smith',
      openAIUrl: env.AGENT_OPENAI_URL,
      openAIKey: env.AGENT_OPENAI_KEY,
      openAIModel: env.AGENT_OPENAI_MODEL,
      openAIStream: env.AGENT_OPENAI_STREAM === 'true',
      embeddingUrl: env.SKILL_EMBEDDING_OPENAI_URL,
      embeddingKey: env.SKILL_EMBEDDING_OPENAI_KEY,
      embeddingModel: env.SKILL_EMBEDDING_OPENAI_MODEL,
      maxContextSize: env.AGENT_OPENAI_MAX_CONTEXT_LENGTH,
    });

    DbManager.addDatabase({
      name: env.AGENT_PG_DB,
      host: env.AGENT_PG_HOST,
      port: Number(env.AGENT_PG_PORT),
      database: env.AGENT_PG_DB,
      user: env.AGENT_PG_USER,
      password: env.AGENT_PG_PASSWORD,
      poolSize: Number(env.AGENT_PG_POOL_SIZE),
    });

    const matrixClient = new MatrixClient({
      matrixServerUrl: env.SKILL_MATRIX_HOMESERVER_URL,
      username: env.SKILL_MATRIX_USERNAME,
      password: env.SKILL_MATRIX_PASSWORD,
      accessToken: env.SKILL_MATRIX_ACCESS_TOKEN,
      deviceId: env.SKILL_MATRIX_DEVICE_ID,
      storagePath: path.resolve(dirname, env.SKILL_MATRIX_STORAGE_PATH),
    });


    this.registerInput(new MatrixInput({ matrixClient }));

    if (env.SMITH_CHROME_ENABLED === 'true' || env.SMITH_CHROME_TOKEN)
    {
      const chromeInput = new ChromeInput({
        token: env.SMITH_CHROME_TOKEN,
        listenHost: env.SMITH_CHROME_HOST || undefined,
        listenPort: Number(env.SMITH_CHROME_PORT || 31749),
      });
      this.registerInput(chromeInput);
      this.registerSkill(new ChromeSkill({ chromeInput }));
    }

    const webChatApiUrl = String(env.SKILL_WEBCHAT_UPSTREAM_API_URL ?? '').trim();
    if (webChatApiUrl && env.SKILL_WEBCHAT_LOGIN && env.SKILL_WEBCHAT_PASSWORD)
    {
      const webChatClient = new WebChatClient({
        apiBaseUrl: webChatApiUrl,
        login: env.SKILL_WEBCHAT_LOGIN,
        password: env.SKILL_WEBCHAT_PASSWORD,
        maxBodySizeBytes: Number(env.SKILL_WEBCHAT_MAX_BODY_SIZE_BYTES ?? (25 * 1024 * 1024)),
      });

      this.registerInput(new WebChatInput({ webChatClient }));
      this.registerSkill(new WebChatSkill({ webChatClient }));
    }

    /* Register MatrixSkill */
    this.registerSkill(new MatrixSkill({ matrixClient, autoAcceptInvites: env.SKILL_MATRIX_AUTO_ACCEPT_INVITES === 'true' }));

    this.registerSkill(new LazyLoadSkill());

    this.registerSkill(new AgentScratchpadSkill());


    const tempFileManager = new TempFileManagerSkill();
    this.registerSkill(tempFileManager);

    this.registerSkill(new MemorySkill({
      url: env.SKILL_EMBEDDING_OPENAI_URL,
      apiKey: env.SKILL_EMBEDDING_OPENAI_KEY,
      model: env.SKILL_EMBEDDING_OPENAI_MODEL ?? 'text-embedding-3-small',
    }));

    /* Register utility skills */
    this.registerSkill(new HttpSkill(), { loadOnDemand: true });

    this.registerSkill(new BraveSearchSkill({
      apiKey: env.BRAVE_SEARCH_API_KEY,
    }), { loadOnDemand: true });

    this.registerSkill(new ZipSkill(), { loadOnDemand: true });

    this.registerSkill(new JavaScriptSandboxSkill({ sandboxJavascriptDirectory }), { loadOnDemand: true });

    /* Register document skills */
    this.registerSkill(new StirlingPdfSkill({ stirlingPdfUrl: env.STIRLING_PDF_SERVER_URL }), { loadOnDemand: true });

    this.registerSkill(new GenerateDocxSkill(), { loadOnDemand: true });

    this.registerSkill(new ReadOfficeSkill(), { loadOnDemand: true });

    /* Register diagram and image skills */
    this.registerSkill(new KrokiDiagramSkill({ endpoint: env.KROKI_SERVER_URL }), { loadOnDemand: true });

    this.registerSkill(new OpenAiImageVisionSkill({
      url: env.SKILL_VISION_OPENAI_URL,
      apiKey: env.SKILL_VISION_OPENAI_KEY,
      model: env.SKILL_VISION_OPENAI_MODEL,
    }), { loadOnDemand: true });

    this.registerSkill(new MistralOcrSkill({
      url: env.SKILL_MISTRAL_OCR_URL,
      apiKey: env.SKILL_MISTRAL_OCR_KEY,
      model: env.SKILL_MISTRAL_OCR_MODEL ?? 'mistral-ocr-latest',
    }), { loadOnDemand: true });

    this.registerSkill(new OpenAiImageSkill({
      url: env.SKILL_IMAGE_OPENAI_URL,
      apiKey: env.SKILL_IMAGE_OPENAI_KEY,
      model: env.SKILL_IMAGE_OPENAI_MODEL,
    }), { loadOnDemand: true });

    /* Register audio skills */
    this.registerSkill(new OpenAiAudioTranscribeSkill({
      url: env.SKILL_AUDIO_OPENAI_URL,
      apiKey: env.SKILL_AUDIO_OPENAI_KEY,
      model: env.SKILL_AUDIO_OPENAI_MODEL,
    }), { loadOnDemand: true });

    /* Register text delegation skill */
    this.registerSkill(new OpenAiChatCompletionSkill({
      url: env.SKILL_TEXT_OPENAI_URL ?? env.AGENT_OPENAI_URL,
      apiKey: env.SKILL_TEXT_OPENAI_KEY ?? env.AGENT_OPENAI_KEY,
      model: env.SKILL_TEXT_OPENAI_MODEL ?? env.AGENT_OPENAI_MODEL,
    }), { loadOnDemand: true });

    this.registerSkill(new OpenAiEmbeddingSkill({
      url: env.SKILL_EMBEDDING_OPENAI_URL,
      apiKey: env.SKILL_EMBEDDING_OPENAI_KEY,
      model: env.SKILL_EMBEDDING_OPENAI_MODEL ?? 'text-embedding-3-small',
    }), { loadOnDemand: true });

    /* Register OpenAIClientSkill */
    const openAIClientSkill = new OpenAIClientSkill();

    openAIClientSkill.registerServer('labo', {
      description: 'LABO LiteLLM source.',
      apiKey: env.OPEAN_AI_CHAT_SERVER_KEY_LABO,
      url: env.OPEAN_AI_CHAT_SERVER_URL_LABO,
    });

    openAIClientSkill.registerServer('openai', {
      description: 'OpenAI official source.',
      apiKey: env.OPEAN_AI_CHAT_SERVER_KEY_OPENAI,
      url: 'https://api.openai.com/',
    });

    openAIClientSkill.registerServer('lmstudio', {
      description: 'Local LM Studio source.',
      apiKey: env.OPEAN_AI_CHAT_SERVER_KEY_LMSTUDIO,
      url: 'http://127.0.0.1:1234/',
    });

    openAIClientSkill.registerModel('labo', 'deepseek-v4-flash-mm', {
      description: 'Fast model hosted on LABO LiteLLM.',
      endpoints: ['chatCompletion'],
    });

    openAIClientSkill.registerModel('openai', 'gpt-5.4-mini', {
      description: 'Balanced OpenAI model for general tasks.',
      endpoints: ['chatCompletion', 'imageGenerate', 'imageEdit', 'audioTranscription'],
    });

    openAIClientSkill.registerModel('openai', env.SKILL_EMBEDDING_OPENAI_MODEL ?? 'text-embedding-3-small', {
      description: 'OpenAI embedding model.',
      endpoints: ['embedding'],
    });

    openAIClientSkill.registerModel('lmstudio', 'qwen3.5-4b', {
      description: 'Local LM Studio model for offline or dev usage.',
      endpoints: ['chatCompletion'],
    });

    this.registerSkill(openAIClientSkill, { loadOnDemand: true });
  }

  async start()
  {
    const tempFileManager = this.skills.get('TempFileManagerSkill');
    await tempFileManager.deleteGlobalFiles();
    await tempFileManager.loadLocalFolder({ folderPath: assetsDirectory, permanent: true });
    await super.start();
  }
}
