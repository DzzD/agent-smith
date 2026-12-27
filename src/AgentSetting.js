import { config } from 'dotenv';
import { AgentUtils } from './AgentUtils.js';

const openAI = prefix => ({ url: `${prefix}_URL`, apiKey: `${prefix}_KEY`, model: `${prefix}_MODEL` });

const agentFields = {
  agentName: 'AGENT_NAME',
  timeZone: 'AGENT_TIME_ZONE',
  browserExtensionEnabled: 'AGENT_BROWSER_EXTENSION_ENABLED',
  eventMaxSize: 'AGENT_EVENT_MAX_SIZE',
  inlineToolMaxSize: 'AGENT_INLINE_TOOL_MAX_SIZE',
  readingToolMaxSize: 'AGENT_READING_TOOL_MAX_SIZE',
};

const sections = {
  agent: {
    ...agentFields,
    api: { host: 'AGENT_API_HOST', port: 'AGENT_API_PORT', publicUrl: 'AGENT_API_PUBLIC_URL', adminEnabled: 'AGENT_ADMIN_API_ENABLED' },
  },
  memory: {
    memoryMaxRetentionMs: 'AGENT_MEMORY_MAX_RETENTION_MS',
    memoryMaxTokens: 'AGENT_MEMORY_MAX_TOKENS',
    mediumMemoryMaxRetentionMs: 'AGENT_MEDIUM_MEMORY_MAX_RETENTION_MS',
    mediumMemoryMaxTokens: 'AGENT_MEDIUM_MEMORY_MAX_TOKENS',
    memoryRecallMaxTokens: 'AGENT_MEMORY_RECALL_MAX_TOKENS',
    memoryRecallMaxRecentMessages: 'AGENT_MEMORY_RECALL_MAX_RECENT_MESSAGES',
    memoryRecallCacheMaxEntries: 'AGENT_MEMORY_RECALL_CACHE_MAX_ENTRIES',
    memoryRecallResultLimit: 'AGENT_MEMORY_RECALL_RESULT_LIMIT',
    memoryRecallMinimumScore: 'AGENT_MEMORY_RECALL_MINIMUM_SCORE',
  },
  client: {
    model: {
      ...openAI('AGENT_OPENAI'),
      stream: 'AGENT_OPENAI_STREAM',
      maxContextSize: 'AGENT_OPENAI_MAX_CONTEXT_LENGTH',
      includeMessageNames: 'AGENT_OPENAI_MESSAGE_NAMES',
      options: 'AGENT_OPENAI_OPTIONS',
    },
    memoryModel: { url: 'AGENT_MEMORY_MODEL_URL', apiKey: 'AGENT_MEMORY_MODEL_KEY', model: 'AGENT_MEMORY_MODEL_NAME' },
  },
  skill: {
    matrix: {
      url: 'SKILL_MATRIX_HOMESERVER_URL', username: 'SKILL_MATRIX_USERNAME', password: 'SKILL_MATRIX_PASSWORD',
      accessToken: 'SKILL_MATRIX_ACCESS_TOKEN', deviceId: 'SKILL_MATRIX_DEVICE_ID',
      storagePath: 'SKILL_MATRIX_STORAGE_PATH', autoAcceptInvites: 'SKILL_MATRIX_AUTO_ACCEPT_INVITES',
    },
    email: {
      address: 'SKILL_EMAIL_ADDRESS', username: 'SKILL_EMAIL_USERNAME', password: 'SKILL_EMAIL_PASSWORD',
      imapHost: 'SKILL_EMAIL_IMAP_HOST', imapPort: 'SKILL_EMAIL_IMAP_PORT', smtpHost: 'SKILL_EMAIL_SMTP_HOST', smtpPort: 'SKILL_EMAIL_SMTP_PORT',
      whitelist: 'SKILL_EMAIL_WHITELIST',
    },
    webChat: {
      url: 'SKILL_WEBCHAT_UPSTREAM_API_URL', login: 'SKILL_WEBCHAT_LOGIN', password: 'SKILL_WEBCHAT_PASSWORD',
      maxBodySizeBytes: 'SKILL_WEBCHAT_MAX_BODY_SIZE_BYTES',
    },
    chatCompletion: {
      url: ['SKILL_TEXT_OPENAI_URL', 'AGENT_OPENAI_URL'],
      apiKey: ['SKILL_TEXT_OPENAI_KEY', 'AGENT_OPENAI_KEY'],
      model: ['SKILL_TEXT_OPENAI_MODEL', 'AGENT_OPENAI_MODEL'],
    },
    embedding: openAI('SKILL_EMBEDDING_OPENAI'),
    memory: { ...openAI('SKILL_EMBEDDING_OPENAI'), minimumScore: 'AGENT_MEMORY_RECALL_MINIMUM_SCORE' },
    vision: openAI('SKILL_VISION_OPENAI'),
    image: openAI('SKILL_IMAGE_OPENAI'),
    audio: openAI('SKILL_AUDIO_OPENAI'),
    audioSpeech: {
      url: 'SKILL_OPENAI_AUDIO_SPEECH_URL',
      apiKey: 'SKILL_OPENAI_AUDIO_SPEECH_API_KEY',
      model: 'SKILL_OPENAI_AUDIO_SPEECH_MODEL',
      voice: 'SKILL_OPENAI_AUDIO_SPEECH_VOICE',
    },
    ocr: openAI('SKILL_MISTRAL_OCR'),
    braveSearch: { url: 'SKILL_BRAVE_SEARCH_URL', apiKey: 'SKILL_BRAVE_SEARCH_KEY' },
    kroki: { url: 'SKILL_KROKI_URL', apiKey: 'SKILL_KROKI_KEY' },
    stirlingPdf: { url: 'SKILL_STIRLING_PDF_URL', apiKey: 'SKILL_STIRLING_PDF_KEY' },
    youtube: { url: 'SKILL_YOUTUBE_URL', apiKey: 'SKILL_YOUTUBE_KEY' },
    openAIChat: {
      labo: { url: 'SKILL_OPENAI_CHAT_SERVER_URL_LABO', apiKey: 'SKILL_OPENAI_CHAT_SERVER_KEY_LABO' },
      openAI: { url: 'SKILL_OPENAI_CHAT_SERVER_URL_OPENAI', apiKey: 'SKILL_OPENAI_CHAT_SERVER_KEY_OPENAI' },
      local: { url: 'SKILL_OPENAI_CHAT_SERVER_URL_LOCAL', apiKey: 'SKILL_OPENAI_CHAT_SERVER_KEY_LOCAL' },
      mistral: { url: 'SKILL_OPENAI_CHAT_SERVER_URL_MISTRAL', apiKey: 'SKILL_OPENAI_CHAT_SERVER_KEY_MISTRAL' },
      mammouth: { url: 'SKILL_OPENAI_CHAT_SERVER_URL_MAMMOUTH', apiKey: 'SKILL_OPENAI_CHAT_SERVER_KEY_MAMMOUTH' },
      deepSeek: { url: 'SKILL_OPENAI_CHAT_SERVER_URL_DEEPSEEK', apiKey: 'SKILL_OPENAI_CHAT_SERVER_KEY_DEEPSEEK' },
      runPod: { url: 'SKILL_OPENAI_CHAT_SERVER_URL_RUNPOD' },
    },
  },
};

const sqlConnectionErrors = /^(?:08[0-9A-Z]{3}|57P0[123]|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN)$/;
const defaults = {
  SKILL_EMBEDDING_OPENAI_MODEL: 'text-embedding-3-small',
  SKILL_MISTRAL_OCR_MODEL: 'mistral-ocr-latest',
};
const agentDefaults = {
  agentUid: '',
  name: 'Agent',
  openAIUrl: null,
  openAIKey: null,
  openAIModel: null,
  openAIStream: false,
  openAIMessageNames: true,
  openAIOptions: Object.freeze({ tool_choice: 'auto', parallel_tool_calls: true, temperature: 1, reasoning_effort: 'low' }),
  maxContextSize: AgentUtils.defaultMaxContextSize,
  readingToolMaxSize: '2%',
  inlineToolMaxSize: '4%',
  eventMaxSize: '15%',
  memoryMaxRetentionMs: 7 * 86400000,
  memoryMaxTokens: '5%',
  mediumMemoryMaxRetentionMs: 30 * 86400000,
  mediumMemoryMaxTokens: '5%',
  memoryRecallMaxTokens: '2%',
  memoryRecallMaxRecentMessages: 6,
  memoryRecallCacheMaxEntries: 100,
  memoryRecallResultLimit: 5,
  memoryRecallMinimumScore: 0.45,
  maxErrorsPerTool: 10,
  maxErrorsPerTask: 15,
  errorRecoverySuccessCount: 3,
  maxIterations: 300,
  httpHost: '127.0.0.1',
  httpPort: 31749,
};
const runtimeSections = { agent: agentFields, memory: sections.memory, client: { model: sections.client.model } };

export class AgentSetting
{
  #env;
  #agentUuid;
  #runtime;

  static from(settings = {})
  {
    if (settings instanceof AgentSetting) return settings;

    const source = settings.settings instanceof AgentSetting ? settings.settings : new AgentSetting();
    const adapted = new AgentSetting({ agentUuid: source.#agentUuid, env: source.#env });
    if (typeof settings.adminApiEnabled === 'boolean') adapted.#env.AGENT_ADMIN_API_ENABLED = String(settings.adminApiEnabled);
    adapted.#runtime = adapted.#buildRuntime(settings, Boolean(settings.settings));
    return adapted;
  }

  static get configuredDatabaseName()
  {
    return process.env.AGENT_PG_DB?.trim();
  }

  constructor({ agentUuid = null, env = process.env, files = [], localFile = null } = {})
  {
    this.#env = { ...env };
    for (const path of files) config({ path, processEnv: this.#env, quiet: true });
    if (localFile) config({ path: localFile, processEnv: this.#env, override: true, quiet: true });
    this.#agentUuid = agentUuid;
    Object.assign(this, this.#createSections(sections));
  }

  forAgent(agentUuid)
  {
    return new AgentSetting({ agentUuid, env: this.#env });
  }

  get agentUuid()
  {
    return this.#agentUuid;
  }

  set agentUuid(agentUuid)
  {
    if (this.#agentUuid && this.#agentUuid !== agentUuid)
    {
      throw new Error('AgentSetting already belongs to another agent.');
    }
    this.#agentUuid = agentUuid;
  }

  async prepare({ uid = this.bootstrap.uid, name = 'Agent' } = {})
  {
    const configuration = await this.#readSection(runtimeSections);
    this.#runtime = this.#resolveRuntime(configuration, uid, name);
    return this;
  }

  async refreshRuntime()
  {
    const runtime = this.runtime;
    if (!runtime.liveModel) return runtime.state;
    const configuration = await this.#readSection(runtimeSections);
    const refreshed = this.#resolveRuntime(configuration, runtime.state.agentUid, runtime.state.defaultName);
    Object.assign(runtime.state, refreshed.state);
    return refreshed.state;
  }

  async readEventLimit()
  {
    if (!this.runtime.liveModel) return this.runtime.state.eventMaxSize;
    const { size, maxContextSize } = await this.#readSection({
      size: sections.agent.eventMaxSize, maxContextSize: sections.client.model.maxContextSize,
    });
    return AgentUtils.resolveSizeLimit(size ?? agentDefaults.eventMaxSize,
      maxContextSize ?? agentDefaults.maxContextSize, 'eventMaxSize');
  }

  #resolveRuntime(configuration, uid, name)
  {
    const { agent, memory, client: { model } } = configuration;
    const optionalMemory = Object.fromEntries(Object.entries(memory).filter(([, value]) => value != null));
    return this.#buildRuntime({
      ...optionalMemory,
      agentUid: uid,
      name: agent.agentName || name,
      defaultName: name,
      timeZone: agent.timeZone?.trim() || undefined,
      readingToolMaxSize: agent.readingToolMaxSize ?? undefined,
      inlineToolMaxSize: agent.inlineToolMaxSize ?? undefined,
      eventMaxSize: agent.eventMaxSize ?? undefined,
      openAIUrl: model.url,
      openAIKey: model.apiKey,
      openAIModel: model.model,
      openAIStream: model.stream === true,
      openAIMessageNames: model.includeMessageNames ?? undefined,
      openAIOptions: model.options ?? undefined,
      maxContextSize: model.maxContextSize ?? undefined,
    }, true);
  }

  get runtime()
  {
    if (!this.#runtime) throw new Error('Prepare AgentSetting before creating an agent.');
    return this.#runtime;
  }

  get bootstrap()
  {
    const env = this.#env;
    return {
      database: {
        name: env.AGENT_PG_DB, database: env.AGENT_PG_DB, host: env.AGENT_PG_HOST,
        port: Number(env.AGENT_PG_PORT ?? 5432), user: env.AGENT_PG_USER, password: env.AGENT_PG_PASSWORD,
        poolSize: Number(env.AGENT_PG_POOL_SIZE ?? 20),
      },
      uid: env.SMITH_AGENT_UID || env.AGENT_UID,
      uuid: env.SMITH_AGENT_UUID || env.AGENT_UUID,
      resetMemory: env.AGENT_MEMORY_RESET_ON_START === '1',
    };
  }

  #buildRuntime(options, liveModel)
  {
    const state = Object.fromEntries(Object.entries(agentDefaults).map(([key, fallback]) =>
      [key, options[key] === undefined ? fallback : options[key]]));
    state.agentUid = String(state.agentUid ?? '').trim();
    state.defaultName = options.defaultName === undefined ? state.name : options.defaultName;
    const timeZone = options.timeZone === undefined ? Intl.DateTimeFormat().resolvedOptions().timeZone : options.timeZone;
    if (typeof timeZone !== 'string' || !/^[A-Za-z]/.test(timeZone))
    {
      throw new RangeError('The agent timeZone must be an IANA time zone, e.g. Europe/Paris.');
    }
    try
    {
      state.timeZone = new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions().timeZone;
    }
    catch (error)
    {
      if (!(error instanceof RangeError)) throw error;
      throw new RangeError('The agent timeZone must be an IANA time zone, e.g. Europe/Paris.', { cause: error });
    }

    state.maxContextSize = Number(state.maxContextSize);
    if (!Number.isSafeInteger(state.maxContextSize) || state.maxContextSize <= 0)
    {
      throw new RangeError('maxContextSize must be a positive integer in tokens.');
    }
    for (const key of ['errorRecoverySuccessCount', 'maxIterations'])
    {
      state[key] = Number(state[key]);
      if (!Number.isSafeInteger(state[key]) || state[key] <= 0)
      {
        throw new RangeError(`${key} must be a positive integer.`);
      }
    }
    for (const key of ['readingToolMaxSize', 'inlineToolMaxSize', 'eventMaxSize'])
    {
      state[key] = AgentUtils.resolveSizeLimit(state[key], state.maxContextSize, key);
    }
    for (const key of ['memoryMaxTokens', 'mediumMemoryMaxTokens', 'memoryRecallMaxTokens'])
    {
      state[key] = AgentUtils.resolveSizeLimit(state[key], state.maxContextSize, key, 1);
    }

    const bootstrap = this.bootstrap;
    state.resetMemoryOnStart = bootstrap.resetMemory;
    return {
      state,
      embedding: { url: options.embeddingUrl ?? null, apiKey: options.embeddingKey ?? null, model: options.embeddingModel ?? null },
      liveModel,
    };
  }

  #createSections(definition)
  {
    const branch = {};
    for (const [name, field] of Object.entries(definition))
    {
      if (typeof field === 'string' || Array.isArray(field))
      {
        Object.defineProperty(branch, name, { get: async () => (await this.#readSection({ [name]: field }))[name] });
      }
      else
      {
        const section = this.#createSections(field);
        Object.defineProperty(branch, name, { enumerable: true, get: () => section });
      }
    }
    // Awaiting a section reads the group. Accessing one property reads only that setting.
    Object.defineProperty(branch, 'then', { value: (resolve, reject) => this.#readSection(definition).then(resolve, reject) });
    return Object.freeze(branch);
  }

  async #readSection(definition)
  {
    const { AgentConfig } = await import('./AgentConfig.js');
    const collect = branch => Object.values(branch).flatMap(field =>
      typeof field === 'string' || Array.isArray(field) ? field : collect(field));
    const keys = [...new Set(collect(definition))];
    let values = {};
    try
    {
      if (this.#agentUuid) values = await new AgentConfig(this.#agentUuid).read(keys);
    }
    catch (error)
    {
      if (!sqlConnectionErrors.test(error.originalError?.code ?? error.cause?.code ?? error.code ?? '')
        && !/timeout exceeded when trying to connect/i.test(error.originalError?.message ?? error.message)) throw error;
    }
    const readKey = key =>
    {
      if (Object.hasOwn(values, key) || key.startsWith('SKILL_OPENAI_CHAT_SERVER_')) return values[key];
      return AgentConfig.readEnvironment(key, this.#env) ?? defaults[key];
    };
    const resolve = branch => Object.fromEntries(Object.entries(branch).map(([name, field]) =>
    {
      if (typeof field === 'string') return [name, readKey(field)];
      if (Array.isArray(field)) return [name, readKey(field[0]) ?? readKey(field[1])];
      return [name, resolve(field)];
    }));
    return resolve(definition);
  }
}
