# Agent Smith

## Console d’administration et configuration PostgreSQL

Copie `.env.example` dans `.env` à la racine du dépôt et renseigne les paramètres PostgreSQL. Lance `npm run db:update` pour créer `global_config`, `agent_config`, `admin_user` et `admin_session`. Les quatre tables contiennent `created_at` et `inserted_at`.

Pour un agent déjà enregistré, importe une fois les réglages existants avant de le redémarrer :

```sh
npm run cli -- agent import-config --uid smith
npm run cli -- admin add-user --login admin
npm run start:admin
```

La migration 028 inscrit les paramètres connus et leurs valeurs par défaut dans la configuration globale. Pour reprendre les valeurs d’un ancien `.env` en global, indique son chemin lors du premier passage de cette migration.

```sh
AGENT_CONFIG_IMPORT_FILE=chemin/vers/ancien.env npm run db:update
```

Les valeurs globales déjà renseignées et les surcharges par agent sont conservées. Les réglages sans valeur par défaut restent vides si aucune valeur n’est fournie.

La commande `admin add-user` lit le mot de passe sur l’entrée standard. Saisis une ligne suivie d’une pression sur Entrée ou transmets-la via un pipe. L’import conserve les réglages déjà enregistrés et reprend `examples/.env` puis `examples/AgentSmith/.env`. Utilise `--file` pour importer depuis un autre fichier. Lors d’une première installation, crée d’abord l’agent avec `npm run cli -- agent add --uid smith --name "Agent Smith"`.

Ouvre `http://127.0.0.1:31750/` ou adapte l’adresse à `AGENT_ADMIN_HTTP_HOST` et `AGENT_ADMIN_HTTP_PORT` dans le `.env` racine. La console liste les agents de la base configurée. Les administrateurs peuvent écrire dans la configuration et gérer les comptes. Les autres comptes ont un accès en lecture, avec les secrets masqués. Les comptes de la console ont leurs propres sessions, valables 30 jours.

Pour monter la console sous un préfixe, définis par exemple `AGENT_ADMIN_HTTP_BASE_PATH=/outils/admin`. La console, ses ressources et son API sont alors servies sous `/outils/admin/`, et le cookie de session est limité à ce chemin. Le proxy inverse doit transmettre le préfixe sans le modifier.

Si le proxy retire le préfixe avant de transmettre les requêtes, laisse Agent Smith monté à la racine (valeur par défaut). Dans ce cas, le proxy doit rediriger l’URL publique sans slash final vers `/outils/admin/` et faire suivre toutes les requêtes sous ce préfixe, y compris celles de l’API. Le cookie est alors émis avec `Path=/`.

Après l’import, le `.env` de l’exemple sert au démarrage (identité et adresse HTTP). Les clés historiques sont reprises en base. Une valeur d’agent prime sur la valeur globale, y compris `false`, `0` et `""`. Les getters asynchrones d’`AgentConfig` lisent PostgreSQL à la volée. Dans l’exemple, les modifications de l’URL, de la clé, du modèle et du streaming du LLM sont prises en compte au prochain appel. Les réglages utilisés pour initialiser les skills et les connexions sont lus au démarrage.

Sans surcharge par agent, une valeur globale absente, `null` ou `""` laisse l’environnement de l’agent s’appliquer. Les valeurs globales `false` et `0` restent prioritaires.

Après `npm run db:update`, **Configuration globale → Models and providers** propose `AGENT_OPENAI_MESSAGE_NAMES`.
Par défaut (`true`), le modèle principal reçoit les champs `name` des messages. Passe le réglage à `false` pour les omettre, sans modifier les noms des outils. Une surcharge par agent est possible et le changement s'applique au prochain appel. Le réglage est aussi utilisable dans le `.env`.

Dans le même groupe, `AGENT_OPENAI_OPTIONS` est un objet JSON qui contient les options d'appel du modèle principal.
La migration 059 l'initialise avec `{"tool_choice":"auto","parallel_tool_calls":true,"temperature":1,"reasoning_effort":"low"}`.
Les modifications s'appliquent au prochain appel. Une surcharge par agent remplace l'objet global entier.

Pour les fournisseurs du groupe **Skill : OpenAI Chat**, les URL et les clés API sont lues uniquement en base. Après `npm run db:update`, configure-les dans la configuration globale. La migration 054 conserve les valeurs globales, reprend les URL par agent lorsqu'elles concordent et supprime les anciennes surcharges de ce groupe. Si plusieurs URL diffèrent sans valeur globale, la migration s'arrête : garde la même URL souhaitée pour le fournisseur sur les agents concernés, puis relance-la. Les surcharges que tu ajoutes ensuite depuis la console restent prioritaires.

## Canal Email

Applique `npm run db:update`, puis renseigne le groupe **Skill : Email** dans la configuration de l’agent : adresse de la boîte,
serveurs IMAP et SMTP, identifiant et mot de passe (ou mot de passe d’application). Les ports par défaut sont 993 et 465 avec TLS
implicite ; les autres ports utilisent STARTTLS. Les mêmes clés `SKILL_EMAIL_*` sont utilisables depuis l’environnement.

Email ne bloque pas le démarrage de l’agent. Il relit ses réglages à chaque tentative et réessaie après dix secondes en cas d’échec.
Le premier relevé prend les mails non lus dans `INBOX`, puis les nouveaux mails. La lecture et les recherches ne les marquent pas comme lus.

Dans **Configuration globale → Skill : Email**, `SKILL_EMAIL_WHITELIST` est une liste JSON de contacts avec les champs `fullname` et `email`.
Elle sert d’annuaire et filtre les expéditeurs en réception, en liste et en recherche. Une liste définie sur un agent reste prioritaire.
Si aucune liste n’est renseignée, tous les expéditeurs sont autorisés par ce filtre ; `[]` n’en autorise aucun.
Ce filtre ne s’applique pas aux destinataires sortants.

`email_get_whitelist` renvoie la liste effective des noms et adresses. Sans liste configurée, il renvoie `whitelist: []` et
`allSendersAllowed: true`. Si la liste configurée est explicitement vide, `allSendersAllowed` vaut `false`.

Le skill propose `email_list`, `email_search`, `email_get` et `email_send`. Utilise le `mailRef` d’un résultat ou d’un mail reçu pour le lire
ou y répondre ; les pièces jointes passent par les fichiers temporaires. Smith retrouve le stream via `In-Reply-To` puis `References` dans
les événements email reçus et envoyés. En l’absence de correspondance dans la même boîte, il ouvre un nouveau stream.

## Delegated task progress

In WebChat, `create_task` updates its existing row in the parent chat: it shows the child’s current action or a count of parallel actions. With no active action, only the task name is shown. Actions use tool names, not arguments or results. The browser extension keeps its existing progress display.

## Agent HTTP services

Run `npm run db:update` on the back-office database and on each agent database before connecting agents. Enable `AGENT_ADMIN_API_ENABLED` in the agent's **Agent : API** configuration. Changes take effect without restarting the agent. If the agent has no HTTP listener running, it checks for activation every five seconds. The agent's `.env` supplies the fallback value.

Before deploying schema 46, back up each Agent Smith database and run `npm run db:update` before restarting the agents and the back office. Migration 042 preserves existing avatars as `avatar` entries in `agent_image`. New avatar uploads are saved as square 512 × 512 PNG images. Migrations 043 and 044 standardize application tables on `created_at` and `updated_at`, preserving existing creation dates. Migration 045 moves the sidebar order to `display_order` on `agent` and, for remote-only entries, on `admin_agent_connection`. Migration 046 adds generated UUIDs where an application table has no UUID identifier, without changing existing primary keys or rebuilding tables.

For an agent that shares the back-office database, set `AGENT_API_PUBLIC_URL` in the agent's database configuration. Set `AGENT_ADMIN_CONNECTION_SECRET` to a persistent 64-character hexadecimal secret in the back-office `.env`. Click the disconnected icon next to the agent in the sidebar. The first connection creates its `smith-admin-console` account. Later connections use the same credentials.

For a remote agent, create an agent account and enter the token printed by the first command in **Connect agent**, together with the agent's HTTP URL and account login.

```sh
npm run cli -- account add --agent smith --login backoffice
npm run cli -- account grant --agent smith --login backoffice --permission agent-admin:read
npm run cli -- account grant --agent smith --login backoffice --permission agent-admin:write
```

The write permission is needed to change the avatar. The back office recognizes agents by the UUID returned by their API. The Configuration screen reads and writes the back-office database and is only available for agents registered in that database. It works even when the agent is offline. The Information screen and avatar thumbnails use only the agent API and require it to be reachable. The back office stores manually configured connections in `admin_agent_connection`, including remote agents that have no local `agent` row. The connection token is stored server-side and excluded from catalog responses.

The agent opens one AppCore HTTP server when an HTTP component or service is registered. Set `AGENT_API_HOST`, `AGENT_API_PORT` and `AGENT_API_PUBLIC_URL` in the agent's **Agent : API** configuration. The agent falls back to its `.env` and listens on `127.0.0.1:31749` by default. Restart the agent after changing the listen address or port. The public URL is optional and is returned by `/agent-admin/information`. Set `AGENT_BROWSER_EXTENSION_ENABLED` to `true` in the agent's database configuration to expose `/browser-extension/requests/...`. Update the agent and browser extension together.

Agent accounts are scoped to one agent. A new account has no permissions. The CLI prints a token when a named account is created or its token is rotated; store it securely. The database keeps only its hash.

```powershell
npm run cli -- account add --agent smith --login alice --fullname "Alice Martin"
npm run cli -- account grant --agent smith --login alice --permission browser-extension:use
npm run cli -- account list --agent smith
```

When upgrading from schema 18, back up the database and run `npm run db:update` before starting the new agent. The migration preserves named accounts, tokens and chat ownership, and grants only `browser-extension:use` to existing accounts. Profiles that used the old shared token need a named account. That permission does not give access to another account's conversations.

Additional services can be registered on the same server. The planned `/statistics` API will use `statistics:read`; it does not exist yet.

## Browser DOM inspection

Call `browser_extension_inspect_dom` with `{}` to read the start of the shared page, or pass a CSS `selector` to narrow the scope. Omit `selector` rather than passing `"None"`. The excerpt and its metadata share the agent's reading budget. `characterCount` and `lineCount` describe the returned excerpt; `totalLength` is the full text length of the inspected page or section. Pass `nextStart` as `start` with the same selector and omit `end` to continue. When `metadataTruncated` is true, use a narrower selector to retrieve more relevant metadata. The browser extension separately caps the serialized action response at 64 KiB of UTF-8.

## Event triggers

Run `npm run db:update` before starting this version (schema 20). `trigger_create` watches future persisted `input_*` events on an existing stream of the same agent. The current conversation becomes the destination automatically; calendar and delegated task streams cannot be destinations. For example, to watch replies from Paul in a Matrix room:

```json
{"watchedChannel":"matrix","watchedStreamId":"!room:example.org","eventType":"input_message","filters":{"senderId":"@paul:example.org","parentMessageId":"$original"},"description":"Surveiller les réponses de Paul"}
```

Filters are combined with AND. `senderId`, `messageId` and `parentMessageId` match exactly; `textContains` matches a case-insensitive substring of a text payload; `data` matches fields in a structured payload, such as `{"reactionKey":"👍"}`. `expiresAt` optionally stops future matches at a timestamp with time zone. `trigger_list` shows this agent’s triggers, and `trigger_delete` takes their `id`.

To follow up asynchronously from stream A, create a narrowly filtered trigger in A for the expected incoming event in stream B. Then send the request to B with the existing channel messaging tool and finish the current turn normally. Do not poll or wait in that turn.

Triggers survive restarts. A match wakes the originating stream with a private `<trigger_event>` carrying `triggerId`, `channel`, `streamId`, and `eventId`, not the matched event content. Use `agent_context_get_stream_event` with the last three fields when the content is needed. Delete unused triggers with `trigger_delete`. Notifications do not appear as chat messages or match other watches. Set `wakeUp: false` to save the notification without requesting a turn.

Use `agent_context_get_stream_file` with the source `channel`, source `streamId`, and the exact `tempFileName` (including folders) to copy one temporary file from another stream of the same agent. The tool returns a new `tempFileName` in the calling stream and never falls back to global storage.

## Current date and time

Each model request ends with a fresh `<current_datetime>` timestamp in the agent's configured `timeZone`, including the UTC offset. The agent uses it as the reference for relative dates and times without a separate tool call.

## Agent size budgets

Configure these options on `Agent`. In the Agent Smith example, use the matching PostgreSQL configuration keys:

| Option | Example configuration key | Default | Raw integer unit |
| --- | --- | --- | --- |
| `readingToolMaxSize` | `AGENT_READING_TOOL_MAX_SIZE` | `2%` | Characters in the formatted read result |
| `inlineToolMaxSize` | `AGENT_INLINE_TOOL_MAX_SIZE` | `4%` | Characters before automatic temporary-file storage |
| `eventMaxSize` | `AGENT_EVENT_MAX_SIZE` | `15%` | UTF-8 bytes for the entire serialized event |

Percentages are based on `maxContextSize` (the model window in tokens, set by `AGENT_OPENAI_MAX_CONTEXT_LENGTH` in the example), using an estimate of 3.6 characters or bytes per token. Raw integers bypass that conversion. These budgets are configured only on the agent, not in skill or event-manager constructors. Fixed technical limits, such as the browser transport cap and the HTTP return-mode body cap, are independent of these budgets.

DOM and temporary-file reads fit both the reading and event limits and keep their pagination cursors. For file reads, pass `nextReadArguments` unchanged. Large results from tools such as HTTP and temporary-file search can be stored as temporary files rather than inserted into the model context. Lazy skill definitions remain inline so compression can still deactivate them when they leave the context.

The agent estimates the complete model input, including the tool declarations and closing instruction. Compression normally starts above 95% of the window and targets 75%. Both values are capped by the input budget after reserving at least 5% for generation (or the configured output token limit, if larger). The effective values appear in `<context_limit>` as `compaction_threshold_tokens` and `compaction_target_tokens`. The final request is measured again after compression and is not sent if it still exceeds the estimated input budget.

The volatile `<runtime_state>` block exposes the current time in the agent's time zone and the configured context limit. After a successful model call, it also includes the requested model, the model reported by the provider when available, the call duration, and input token usage for that stream's last successful call. The input total uses API usage when available and falls back to an estimate. System instructions (excluding skills), skill descriptions, tool schemas, messages, and the short-term memory block sent to the model are estimated separately as tokens and percentages of the configured limit. The runtime block is not stored in the conversation journal or short-term memory.

## Automatic memory

Agent creates a memory engine at startup by default. Subclasses can override `createMemoryEngine()` to customize it, or return `null` to disable it.

The memory engine reads `AGENT_MEMORY_MODEL_NAME`, `AGENT_MEMORY_MODEL_URL`, and `AGENT_MEMORY_MODEL_KEY` before each LLM call. The name and URL are required; the key is optional for providers that do not require authentication. Changes do not require restarting the agent. The engine never uses the primary model's connection settings. Embeddings use separate settings.

Use `AGENT_MEMORY_MAX_RETENTION_MS` and `AGENT_MEMORY_MAX_TOKENS` for short-term limits, and `AGENT_MEDIUM_MEMORY_MAX_RETENTION_MS` and `AGENT_MEDIUM_MEMORY_MAX_TOKENS` for medium-term limits.

For a clean test run, use `AGENT_MEMORY_RESET_ON_START=1 npm start`. This permanently clears only the starting agent's persisted short-term memory. The conversation history is unchanged, and short-term memory starts collecting new facts immediately. Leave the flag unset for normal restarts.

The memory engine processes incoming and outgoing messages in order without blocking the main agent. It uses up to 10 preceding messages from the same stream to interpret the current event. Local echoes received from WebChat and Matrix are persisted as inactive `output_message` events, so they remain available to memory after restart without entering the main conversation prompt or waking the agent. A custom engine can set `maxRecentEvents` and `maxRecentTokens` (defaults to the fact budget). The oldest preceding messages are dropped first to fit the context budget.

Short- and medium-term facts are shared across streams of the same agent, restored from `agent.short_memory` (schema 21), and never written to stream history. Both levels use the same snapshot; existing short-term-only snapshots still load. The agent assembles the cached global `<short_term>` and `<medium_term>` sections together with the current stream's `<long_term_index>` in one volatile `<memory>` block, omitting empty sections.

The limits apply on restoration and during event processing. `memoryMaxRetentionMs` defaults to 7 days and `mediumMemoryMaxRetentionMs` to 30 days from promotion. `memoryMaxTokens` and `mediumMemoryMaxTokens` independently accept a positive integer or a percentage of the main model context window (both default to `5%`). Token estimates use the main chat client's current `averageCharsPerToken`. After startup, no maintenance runs while the queue is empty.

The worker filters outgoing facts in batches, using separate prompts for promotion to medium-term and permanent memory. Failed filtering or snapshot writes are retried on the next event or restart. Selected permanent facts and explicit `memory_memorize` requests enter a separate in-memory FIFO in `MemoryEngine`. The storage worker uses the same chat LLM to prepare a title and description, embeds the description, and stores the original content and attachments. It uses the registered memory embedding client, or the agent context embedding client when no memory skill is registered. Failed storage is logged and does not stop either worker; a restart can lose queued requests.

`memory_memorize` returns `{"status":"queued"}`, not a persisted memory ID. `memory_remember` searches all memories of the current agent: semantic (default), lexical (`mode: "lexical"`), or both fused with Reciprocal Rank Fusion (`mode: "hybrid"`). Lexical matches weight title, description, and content in that order. `memory_get` reads a memory's complete content and attachment metadata by UUID. `memory_file_download` retrieves an attached file by ID.

When an embedding client is configured, each incoming event schedules a background recall based on its stream's recent messages. The memory LLM updates that stream's active keywords, and newly active terms are searched without blocking or waking the agent. The `<long_term_index>` contains UUIDs, descriptions, and a `pertinence` attribute with the semantic cosine similarity when available. This is distinct from the internal hybrid RRF ranking score. Use `memory_get` to read a relevant reference directly. Keywords and recalled references are private to each channel/stream; the FIFO search cache is shared by the agent and invalidated when memories change. Recall state is not persisted.

Runtime context statistics estimate tokens for the complete memory message and for each level separately. The estimate for other messages excludes memory, and the overall input count uses API-reported tokens when available.

Configure `memoryRecallMaxTokens` as a positive integer or a percentage of the context window (default `2%`), `memoryRecallMaxRecentMessages` (default `6`), `memoryRecallCacheMaxEntries` (default `100`), `memoryRecallResultLimit` (default `5` per keyword), and `memoryRecallMinimumScore` (default `0.45` before hybrid fusion). The example exposes matching `AGENT_MEMORY_RECALL_*` variables.

Back up the database and run `npm run db:update` before deploying schema 22. Existing memory IDs, content and files are preserved. The migration copies the old key into the initial description and leaves the new vector empty, since the old vectors do not represent that description. These memories are immediately searchable in lexical mode. To rebuild semantic search, call `await agent.memoryEngine.enqueueLegacyMemories({ limit: 100 })` on each running agent with an embedding client configured. Let the batch finish before submitting another; rows with a null `description_embedding` remain eligible for retry. The worker updates descriptions and vectors in place, without replacing the original content or files.

Schema 23 preserves agent memories and attachments when their originating stream is deleted. Only `streamUuid` is cleared. Run `npm run db:update` before starting this version.

## On-demand skills

Every registered skill must have a non-empty `description`. Use specific keywords, such as `extract text from a PDF`. Register a skill with `agent.registerSkill(skill, { loadOnDemand: true })` to show only its name and description in the `<lazyload>` section of the system prompt. Loading returns the tool definitions and usage rules in the conversation without changing the declared tools.

1. Find the skill in `<lazyload>`, or call `agent_skill_search` with `{"query":"extract text from a PDF"}` to search by skill and tool metadata.
2. Call `agent_skill_load` with the exact `skillName`. Its response contains the skill prompt and complete tool definitions, including their parameter schemas.
3. In the next tool round, call `agent_skill_tool_call` with the exact tool name and its argument object. For example: `{"toolName":"example_lookup","arguments":{"query":"annual report"}}`. Keep calling permanent tools directly.

Call `agent_skill_search` with `{}` to list all on-demand skills in name order without loading them. Both listing and search return up to 20 skills per page, with descriptions capped at 400 characters each. If the response includes `nextOffset`, pass it as `offset` with the same `query` (or still omit `query` for listing). If `nextOffset` is absent, there are no more results.

Loading does not change the system prompt or the declared tools. An on-demand skill can only be called in a stream whose active history still contains its load result. If compression removes it, call `agent_skill_load` again. The former name `load_skill` is recognized only in existing history. If the provider delivers a direct call to a loaded, undeclared tool, Agent Smith redirects it to the dispatcher and logs the model, tool name and call ID.

Tool arguments are checked with JSON Schema 2020-12 (the default dialect of MCP 2025-11-25), including standard formats such as `uuid`. Validators are cached per parameter schema. Skills keep their existing execution and authorization checks.

When validation identifies a bad parameter, the tool error names it and explains how to retry: supply a valid value for a required parameter, or omit an optional parameter if the schema allows it. Skill handlers can use `_invalidToolArgument(toolName, parameter, reason)` for checks performed during execution. Failures that do not identify a bad parameter keep their normal error message.

## YouTube transcripts

Set `SKILL_YOUTUBE_KEY` in the example agent's database configuration to enable the on-demand `YoutubeSkill`. For a custom agent, register `new YoutubeSkill({ apiKey })` with `{ loadOnDemand: true }`, and register `HttpSkill` and `TempFileManagerSkill`. `YoutubeSkill` uses the registered `HttpSkill` internally; it does not need to be loaded in the conversation.

Load `YoutubeSkill` with `agent_skill_load`, then call `agent_skill_tool_call` with:

```json
{"toolName":"youtube_get_transcript","arguments":{"url":"https://youtu.be/dQw4w9WgXcQ","lang":"en"}}
```

`lang` is optional. If that caption language is unavailable, Supadata can return another one; `lang` in the result is the actual language, and `availableLangs` lists the available languages. The full `content` contains text segments with offsets and durations in milliseconds. When the result exceeds the agent's inline budget, read the complete JSON with `temp_file_read` using the returned `tempFileName` and follow `nextReadArguments` as needed.

The tool uses [Supadata's native mode](https://docs.supadata.ai/get-transcript), which works within the free plan's credit and rate limits. It retrieves existing captions, including YouTube's automatically generated captions, and never starts paid AI transcription. Native requests consume Supadata credits, including requests for videos without captions. The tool reports missing captions, inaccessible videos, quota or rate limits, and other API failures without retrying in a different mode.
