# Agent Smith

## Delegated task progress

In WebChat, `create_task` updates its existing row in the parent chat: it shows the child’s current action or a count of parallel actions. With no active action, only the task name is shown. Actions use tool names, not arguments or results. The browser extension keeps its existing progress display.

## Agent HTTP services

The agent owns one AppCore HTTP server and opens no port unless a service is registered. Configure `AGENT_HTTP_HOST` and `AGENT_HTTP_PORT` in the example (defaults: `127.0.0.1:31749`). Set `SMITH_BROWSER_EXTENSION_ENABLED=true` to expose `/browser-extension/requests/...`. The old `/requests/...` path and shared extension token are no longer supported. Update the agent and browser extension together.

Agent accounts are scoped to one agent. A new account has no permissions. The CLI prints a token when a named account is created or its token is rotated; store it securely. The database keeps only its hash.

```powershell
npm run cli -- account add --agent smith --login alice --fullname "Alice Martin"
npm run cli -- account grant --agent smith --login alice --permission browser-extension:use
npm run cli -- account list --agent smith
```

When upgrading from schema 18, back up the database and run `npm run db:update` before starting the new agent. The migration preserves named accounts, tokens and chat ownership, and grants only `browser-extension:use` to existing accounts. Profiles that used the old shared token need a named account. That permission does not give access to another account's conversations.

Additional services can be registered on the same server. The planned `/statistics` API will use `statistics:read`; it does not exist yet. There is no generated dashboard or administration server in this change.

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

Configure these options on `Agent`. In the Agent Smith example, use the matching environment variables:

| Option | Example environment variable | Default | Raw integer unit |
| --- | --- | --- | --- |
| `readingToolMaxSize` | `AGENT_READING_TOOL_MAX_SIZE` | `2%` | Characters in the formatted read result |
| `inlineToolMaxSize` | `AGENT_INLINE_TOOL_MAX_SIZE` | `4%` | Characters before automatic temporary-file storage |
| `eventMaxSize` | `AGENT_EVENT_MAX_SIZE` | `15%` | UTF-8 bytes for the entire serialized event |

Percentages are based on `maxContextSize` (the model window in tokens, set by `AGENT_OPENAI_MAX_CONTEXT_LENGTH` in the example), using an estimate of 3.6 characters or bytes per token. Raw integers bypass that conversion. These budgets are configured only on the agent, not in skill or event-manager constructors. Fixed technical limits, such as the browser transport cap and the HTTP return-mode body cap, are independent of these budgets.

DOM and temporary-file reads fit both the reading and event limits and keep their pagination cursors. For file reads, pass `nextReadArguments` unchanged. Large results from tools such as HTTP and temporary-file search can be stored as temporary files rather than inserted into the model context. Lazy skill definitions remain inline so compression can still deactivate them when they leave the context.

The agent estimates the complete model input, including the tool declarations and closing instruction. Compression normally starts above 95% of the window and targets 75%. Both values are capped by the input budget after reserving at least 5% for generation (or the configured output token limit, if larger). The effective values appear in `<context_limit>` as `compaction_threshold_tokens` and `compaction_target_tokens`. The final request is measured again after compression and is not sent if it still exceeds the estimated input budget.

The volatile `<runtime_state>` block exposes the current time in the agent's time zone and the configured context limit. After a successful model call, it also includes the requested model, the model reported by the provider when available, the call duration, and input token usage for that stream's last successful call. The input total uses API usage when available and falls back to an estimate. System instructions (excluding skills), skill descriptions, tool schemas, messages, and the short-term memory block sent to the model are estimated separately as tokens and percentages of the configured limit. The runtime block is not stored in the conversation journal or short-term memory.

## Automatic memory

Agent creates a memory engine at startup by default. Its separate chat completion client inherits the agent's URL, API key and model. Subclasses can override `createMemoryEngine()` to customize it, or return `null` to disable it.

The Agent Smith example reads `AGENT_MEMORY_MAX_RETENTION_MS` and `AGENT_MEMORY_MAX_TOKENS` for short-term limits, and `AGENT_MEDIUM_MEMORY_MAX_RETENTION_MS` and `AGENT_MEDIUM_MEMORY_MAX_TOKENS` for medium-term limits. Its factory reads the optional `AGENT_MEMORY_OPENAI_URL`, `AGENT_MEMORY_OPENAI_KEY` and `AGENT_MEMORY_OPENAI_MODEL` overrides. None are required.

For a clean test run, use `AGENT_MEMORY_RESET_ON_START=1 npm start`. This permanently clears only the starting agent's persisted short-term memory. The conversation history is unchanged, and short-term memory starts collecting new facts immediately. Leave the flag unset for normal restarts.

The memory engine processes incoming and outgoing messages in order without blocking the main agent. It uses up to 10 preceding messages from the same stream to interpret the current event. Local echoes received from WebChat and Matrix are persisted as inactive `output_message` events, so they remain available to memory after restart without entering the main conversation prompt or waking the agent. A custom engine can set `maxRecentEvents` and `maxRecentTokens` (defaults to the fact budget). The oldest preceding messages are dropped first to fit the context budget.

Short- and medium-term facts are shared across streams of the same agent, restored from `agent.short_memory` (schema 21), and never written to stream history. Both levels use the same snapshot; existing short-term-only snapshots still load. The agent assembles the cached global `<short_term>` and `<medium_term>` sections together with the current stream's `<long_term_index>` in one volatile `<memory>` block, omitting empty sections.

The limits apply on restoration and during event processing. `memoryMaxRetentionMs` defaults to 7 days and `mediumMemoryMaxRetentionMs` to 30 days from promotion. `memoryMaxTokens` and `mediumMemoryMaxTokens` independently accept a positive integer or a percentage of the main model context window (both default to `5%`). Token estimates use the main chat client's current `averageCharsPerToken`. After startup, no maintenance runs while the queue is empty.

The worker filters outgoing facts in batches, using separate prompts for promotion to medium-term and permanent memory. Failed filtering or snapshot writes are retried on the next event or restart. Selected permanent facts and explicit `memory_memorize` requests enter a separate in-memory FIFO in `MemoryEngine`. The storage worker uses the same chat LLM to prepare a title and description, embeds the description, and stores the original content and attachments. It uses the registered memory embedding client, or the agent context embedding client when no memory skill is registered. Failed storage is logged and does not stop either worker; a restart can lose queued requests.

`memory_memorize` returns `{"status":"queued"}`, not a persisted memory ID. `memory_remember` searches all memories of the current agent: semantic (default), lexical (`mode: "lexical"`), or both fused with Reciprocal Rank Fusion (`mode: "hybrid"`). Lexical matches weight title, description, and content in that order. `memory_get` reads a memory's complete content and attachment metadata by UUID. `memory_file_download` retrieves an attached file by ID.

When an embedding client is configured, each incoming event schedules a background recall based on its stream's recent messages. The memory LLM updates that stream's active keywords, and newly active terms are searched without blocking or waking the agent. The `<long_term_index>` contains only UUIDs and descriptions. Use `memory_get` to read a relevant reference directly. Keywords and recalled references are private to each channel/stream; the FIFO search cache is shared by the agent and invalidated when memories change. Recall state is not persisted.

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

Set `SUPADATA_API_KEY` in the environment or the example's `examples/.env` to enable the on-demand `YoutubeSkill`. Leave it unset to disable the skill. For a custom agent, register `new YoutubeSkill({ apiKey })` with `{ loadOnDemand: true }`, and register `HttpSkill` and `TempFileManagerSkill`. `YoutubeSkill` uses the registered `HttpSkill` internally; it does not need to be loaded in the conversation.

Load `YoutubeSkill` with `agent_skill_load`, then call `agent_skill_tool_call` with:

```json
{"toolName":"youtube_get_transcript","arguments":{"url":"https://youtu.be/dQw4w9WgXcQ","lang":"en"}}
```

`lang` is optional. If that caption language is unavailable, Supadata can return another one; `lang` in the result is the actual language, and `availableLangs` lists the available languages. The full `content` contains text segments with offsets and durations in milliseconds. When the result exceeds the agent's inline budget, read the complete JSON with `temp_file_read` using the returned `tempFileName` and follow `nextReadArguments` as needed.

The tool uses [Supadata's native mode](https://docs.supadata.ai/get-transcript), which works within the free plan's credit and rate limits. It retrieves existing captions, including YouTube's automatically generated captions, and never starts paid AI transcription. Native requests consume Supadata credits, including requests for videos without captions. The tool reports missing captions, inaccessible videos, quota or rate limits, and other API failures without retrying in a different mode.
