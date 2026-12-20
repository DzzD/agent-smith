import { DbQueryAgentConfig } from './app/db/queries/DbQueryAgentConfig.js';

export class AgentConfig
{
  static #instance;

  static #definitions = Object.freeze({
    AGENT_ADMIN_API_ENABLED: ['Enable the administration API.', 'boolean'],
    AGENT_API_HOST: ['Listen address (restart required).', 'string'],
    AGENT_API_PORT: ['Listen port (restart required).', 'number'],
    AGENT_API_PUBLIC_URL: ['Public API base URL.', 'string'],
    AGENT_BROWSER_EXTENSION_ENABLED: ["Enable the browser extension channel.", 'boolean'],
    AGENT_EVENT_MAX_SIZE: ["Maximum event size.", 'size'],
    AGENT_INLINE_TOOL_MAX_SIZE: ["Maximum size of tool results included inline in the context.", 'size'],
    AGENT_MEDIUM_MEMORY_MAX_RETENTION_MS: ["Medium-term memory retention (ms)", 'size'],
    AGENT_MEDIUM_MEMORY_MAX_TOKENS: ["Medium-term memory token budget", 'size'],
    AGENT_MEMORY_MAX_RETENTION_MS: ["Short-term memory retention (ms)", 'size'],
    AGENT_MEMORY_MAX_TOKENS: ["Short-term memory token budget", 'size'],
    AGENT_MEMORY_MODEL_KEY: ['Memory engine model API key', 'string'],
    AGENT_MEMORY_MODEL_NAME: ['Model used by the memory engine', 'string'],
    AGENT_MEMORY_MODEL_URL: ['Memory engine model URL', 'string'],
    AGENT_MEMORY_RECALL_CACHE_MAX_ENTRIES: ["Memory recall cache limit (entries)", 'size'],
    AGENT_MEMORY_RECALL_MAX_RECENT_MESSAGES: ["Recent messages used for memory recall", 'size'],
    AGENT_MEMORY_RECALL_MAX_TOKENS: ["Memory recall token budget", 'size'],
    AGENT_MEMORY_RECALL_MINIMUM_SCORE: ["Minimum memory recall similarity score", 'size'],
    AGENT_MEMORY_RECALL_RESULT_LIMIT: ["Memory recall result limit", 'size'],
    AGENT_NAME: ["Agent name", 'string'],
    AGENT_OPENAI_KEY: ["Primary model API key", 'string'],
    AGENT_OPENAI_MAX_CONTEXT_LENGTH: ["Primary model context length", 'number'],
    AGENT_OPENAI_MESSAGE_NAMES: ["Send message names to the primary model", 'boolean'],
    AGENT_OPENAI_MODEL: ["Primary model", 'string'],
    AGENT_OPENAI_OPTIONS: ["Additional request options for the primary model (JSON object)", 'json'],
    AGENT_OPENAI_STREAM: ["Stream primary model responses", 'boolean'],
    AGENT_OPENAI_URL: ["Primary model URL", 'string'],
    AGENT_READING_TOOL_MAX_SIZE: ["Maximum amount of data read by tools.", 'size'],
    AGENT_TIME_ZONE: ["IANA time zone for the agent.", 'string'],
    SKILL_AUDIO_OPENAI_KEY: ["API key for the audio transcription provider.", 'string'],
    SKILL_AUDIO_OPENAI_MODEL: ["Model used for audio transcription.", 'string'],
    SKILL_AUDIO_OPENAI_URL: ["URL of the audio transcription provider.", 'string'],
    SKILL_BRAVE_SEARCH_KEY: ["Brave Search API key.", 'string'],
    SKILL_BRAVE_SEARCH_URL: ["Base URL of the Brave Search API.", 'string'],
    SKILL_EMAIL_ADDRESS: ["Email address of the agent's mailbox.", 'string'],
    SKILL_EMAIL_IMAP_HOST: ["IMAP server hostname.", 'string'],
    SKILL_EMAIL_IMAP_PORT: ["IMAP port (default: 993; other ports use STARTTLS).", 'number'],
    SKILL_EMAIL_PASSWORD: ["Password or app password for the email mailbox.", 'string'],
    SKILL_EMAIL_SMTP_HOST: ["SMTP server hostname.", 'string'],
    SKILL_EMAIL_SMTP_PORT: ["SMTP port (default: 465; other ports use STARTTLS).", 'number'],
    SKILL_EMAIL_USERNAME: ["Username for the email mailbox.", 'string'],
    SKILL_EMAIL_WHITELIST: ["Allowed sender contacts as a JSON array of { fullname, email }. Unset allows all senders.", 'json'],
    SKILL_EMBEDDING_OPENAI_KEY: ["API key for the embedding provider.", 'string'],
    SKILL_EMBEDDING_OPENAI_MODEL: ["Model used to generate embeddings.", 'string'],
    SKILL_EMBEDDING_OPENAI_URL: ["URL of the embedding provider.", 'string'],
    SKILL_IMAGE_OPENAI_KEY: ["API key for the image generation provider.", 'string'],
    SKILL_IMAGE_OPENAI_MODEL: ["Model used for image generation.", 'string'],
    SKILL_IMAGE_OPENAI_URL: ["URL of the image generation provider.", 'string'],
    SKILL_KROKI_KEY: ["Bearer token for an authenticated Kroki proxy.", 'string'],
    SKILL_KROKI_URL: ["Kroki server URL.", 'string'],
    SKILL_MATRIX_ACCESS_TOKEN: ["Access token for the Matrix account.", 'string'],
    SKILL_MATRIX_AUTO_ACCEPT_INVITES: ["Automatically accept Matrix invitations.", 'boolean'],
    SKILL_MATRIX_DEVICE_ID: ["Matrix device ID.", 'string'],
    SKILL_MATRIX_HOMESERVER_URL: ["Matrix homeserver URL.", 'string'],
    SKILL_MATRIX_PASSWORD: ["Password for the Matrix account.", 'string'],
    SKILL_MATRIX_STORAGE_PATH: ["Storage directory for the Matrix client.", 'string'],
    SKILL_MATRIX_USERNAME: ["Username for the Matrix account.", 'string'],
    SKILL_MISTRAL_OCR_KEY: ["API key for the Mistral OCR provider.", 'string'],
    SKILL_MISTRAL_OCR_MODEL: ["Model used for Mistral OCR.", 'string'],
    SKILL_MISTRAL_OCR_URL: ["URL of the Mistral OCR provider.", 'string'],
    SKILL_OPENAI_AUDIO_SPEECH_API_KEY: ["API key for the speech synthesis provider.", 'string'],
    SKILL_OPENAI_AUDIO_SPEECH_MODEL: ["Model used for speech synthesis.", 'string'],
    SKILL_OPENAI_AUDIO_SPEECH_URL: ["URL of the speech synthesis provider.", 'string'],
    SKILL_OPENAI_AUDIO_SPEECH_VOICE: ["Default voice used for speech synthesis.", 'string'],
    SKILL_OPENAI_CHAT_SERVER_KEY_DEEPSEEK: ["DeepSeek API key.", 'string'],
    SKILL_OPENAI_CHAT_SERVER_KEY_LABO: ["API key for the Labo model server.", 'string'],
    SKILL_OPENAI_CHAT_SERVER_KEY_LOCAL: ["Local model server API key.", 'string'],
    SKILL_OPENAI_CHAT_SERVER_KEY_MAMMOUTH: ["Mammouth API key.", 'string'],
    SKILL_OPENAI_CHAT_SERVER_KEY_MISTRAL: ["Mistral API key.", 'string'],
    SKILL_OPENAI_CHAT_SERVER_KEY_OPENAI: ["API key for the official OpenAI server.", 'string'],
    SKILL_OPENAI_CHAT_SERVER_URL_DEEPSEEK: ["URL of the DeepSeek model server.", 'string'],
    SKILL_OPENAI_CHAT_SERVER_URL_LABO: ["URL of the Labo model server.", 'string'],
    SKILL_OPENAI_CHAT_SERVER_URL_LOCAL: ["URL of the local model server.", 'string'],
    SKILL_OPENAI_CHAT_SERVER_URL_MAMMOUTH: ["URL of the Mammouth model server.", 'string'],
    SKILL_OPENAI_CHAT_SERVER_URL_MISTRAL: ["URL of the Mistral model server.", 'string'],
    SKILL_OPENAI_CHAT_SERVER_URL_OPENAI: ["URL of the official OpenAI server.", 'string'],
    SKILL_OPENAI_CHAT_SERVER_URL_RUNPOD: ["URL of the RunPod model server.", 'string'],
    SKILL_STIRLING_PDF_KEY: ["API key for an authenticated Stirling PDF server.", 'string'],
    SKILL_STIRLING_PDF_URL: ["Stirling PDF server URL.", 'string'],
    SKILL_TEXT_OPENAI_KEY: ["API key for the text delegation provider.", 'string'],
    SKILL_TEXT_OPENAI_MODEL: ["Model used for text delegation.", 'string'],
    SKILL_TEXT_OPENAI_URL: ["URL of the text delegation provider.", 'string'],
    SKILL_VISION_OPENAI_KEY: ["API key for the vision provider.", 'string'],
    SKILL_VISION_OPENAI_MODEL: ["Model used for vision.", 'string'],
    SKILL_VISION_OPENAI_URL: ["URL of the vision provider.", 'string'],
    SKILL_WEBCHAT_LOGIN: ["Username for the WebChat account.", 'string'],
    SKILL_WEBCHAT_MAX_BODY_SIZE_BYTES: ["Maximum WebChat request body size in bytes.", 'number'],
    SKILL_WEBCHAT_PASSWORD: ["Password for the WebChat account.", 'string'],
    SKILL_WEBCHAT_UPSTREAM_API_URL: ["URL of the upstream WebChat API.", 'string'],
    SKILL_YOUTUBE_KEY: ["Supadata API key for YouTube transcripts.", 'string'],
    SKILL_YOUTUBE_URL: ["Base URL of the Supadata API for YouTube transcripts.", 'string'],
  });

  static #previousKeys = {
    AGENT_API_HOST: 'AGENT_HTTP_HOST',
    AGENT_API_PORT: 'AGENT_HTTP_PORT',
    AGENT_BROWSER_EXTENSION_ENABLED: 'SMITH_BROWSER_EXTENSION_ENABLED',
    AGENT_NAME: 'SMITH_AGENT_NAME',
    SKILL_BRAVE_SEARCH_KEY: 'BRAVE_SEARCH_API_KEY',
    SKILL_KROKI_URL: 'KROKI_SERVER_URL',
    SKILL_STIRLING_PDF_URL: 'STIRLING_PDF_SERVER_URL',
    SKILL_YOUTUBE_KEY: 'SUPADATA_API_KEY',
  };

  static
  {
    for (const key of Object.keys(this.#definitions))
    {
      Object.defineProperty(this, key, { get: () => this.get(key) });
    }
  }

  constructor(agentUuid)
  {
    this.agentUuid = agentUuid;
  }

  static initialize(agentUuid)
  {
    if (!agentUuid) throw new Error('AgentConfig requires an agent UUID.');
    if (this.#instance && this.#instance.agentUuid !== agentUuid)
    {
      throw new Error('AgentConfig already belongs to another agent in this process.');
    }
    this.#instance ??= new AgentConfig(agentUuid);
  }

  static get keys()
  {
    return Object.keys(this.#definitions);
  }

  static isBootstrap(key)
  {
    return key === 'AGENT_ADMIN_HTTP_BASE_PATH' ||
      /^(AGENT_PG_|(?:SMITH_)?AGENT_(?:UID|UUID|TOKEN)$|AGENT_(?:ADMIN_)?HTTP_(?:HOST|PORT)$|AGENT_ADMIN_CONNECTION_SECRET$|AGENT_MEMORY_RESET_ON_START$)/.test(key);
  }

  static isSecret(key)
  {
    return /(?:^|_)(?:PASSWORD|PASSWD|SECRET|TOKEN|KEY|BEARER)(?:_|$)/.test(key);
  }

  static isAgentOnly(key)
  {
    return /^(?:OPEAN_AI_CHAT_SERVER_|AGENT_(?:ADMIN_API_ENABLED|API_(?:HOST|PORT|PUBLIC_URL)|HTTP_(?:HOST|PORT))$)/.test(key);
  }

  static getType(key)
  {
    return Object.hasOwn(this.#definitions, key) ? this.#definitions[key][1] : 'json';
  }

  static validate(key, value)
  {
    if (value === undefined || value === null) return;
    const type = this.getType(key);
    if (key === 'AGENT_OPENAI_OPTIONS' && (typeof value !== 'object' || Array.isArray(value)))
    {
      throw new TypeError('AGENT_OPENAI_OPTIONS must be a JSON object.');
    }
    if (key === 'AGENT_API_PORT')
    {
      if (Number.isInteger(value) && value >= 0 && value <= 65535) return;
      throw new TypeError('AGENT_API_PORT must be an integer between 0 and 65535.');
    }
    if (key === 'AGENT_API_HOST' && (typeof value !== 'string' || value.trim() !== value || !value || /\s/.test(value)))
    {
      throw new TypeError('AGENT_API_HOST must be a hostname or IP address.');
    }
    if (key === 'AGENT_API_PUBLIC_URL' && value !== '')
    {
      const url = typeof value === 'string' ? URL.parse(value) : null;
      if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
      {
        throw new TypeError('AGENT_API_PUBLIC_URL must be an HTTP or HTTPS base URL.');
      }
    }
    if (key === 'AGENT_TIME_ZONE' && value !== '')
    {
      try { new Intl.DateTimeFormat('fr', { timeZone: value }); }
      catch { throw new TypeError('AGENT_TIME_ZONE must be a valid IANA time zone.'); }
    }
    if (type === 'number' && Number.isSafeInteger(value) && value > 0) return;
    if (type === 'json' || (type !== 'number' && typeof value === type)) return;
    if (type === 'size' && (Number.isFinite(value) || (typeof value === 'string' && /^\d+(?:\.\d+)?%$/.test(value)))) return;
    throw new TypeError(`Invalid value for ${key}: expected ${type}.`);
  }

  static importSettings(env, { legacyKeys = false } = {})
  {
    return Object.entries(this.#definitions).map(([key, [description]]) =>
    {
      const previousKey = this.#previousKeys[key];
      return { key: legacyKeys && previousKey ? previousKey : key, description, value: this.readEnvironment(key, env) };
    });
  }

  static readEnvironment(key, env)
  {
    const previousKey = this.#previousKeys[key];
    const type = this.getType(key);
    let value = env[key] ?? (previousKey ? env[previousKey] : undefined);
    if (key === 'AGENT_API_HOST' || key === 'AGENT_API_PUBLIC_URL') value = value?.trim() || undefined;
    if (value !== undefined && type !== 'string')
    {
      if (value.trim() === '') value = undefined;
      else if (key === 'AGENT_OPENAI_OPTIONS') value = JSON.parse(value);
      else if (type === 'boolean' && /^(?:true|false)$/i.test(value)) value = value.toLowerCase() === 'true';
      else if (type !== 'boolean' && !value.endsWith('%')) value = Number(value);
    }
    this.validate(key, value);
    return value;
  }

  static async get(key)
  {
    return (await this.getMany([key]))[key];
  }

  static getMany(keys = this.keys)
  {
    if (!this.#instance) throw new Error('Initialize AgentConfig before reading settings.');
    return this.#instance.read(keys);
  }

  async read(keys)
  {
    const rows = await new DbQueryAgentConfig().list(this.agentUuid, keys);
    return Object.fromEntries(rows.filter(({ source, value }) =>
      source === 'agent' || (source === 'global' && value !== null && value !== '')).map(({ key, value }) => [key, value]));
  }
}
