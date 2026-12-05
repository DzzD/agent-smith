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

## Injecting instructions into another stream

Use `inject_stream_instruction` to add private instructions to another existing stream of the same agent so it can act from that stream's context. Include relevant facts, any action to take now, and what to do when future messages arrive. Streams do not share conversation history. For example:

```json
{"channel":"webchat","streamId":"release-review","message":"Ask the reviewers for the release date. When they confirm it, use inject_stream_instruction to add the date to the source stream and ask yourself to update the rollout plan there."}
```

The instruction is persisted in the target stream and rendered in its context as an instruction from yourself, not an incoming user message. The source channel and stream ID are inferred from the current execution context:

```xml
<self_instruction from="yourself" sourceChannel="matrix" sourceStreamId="release-planning">
<![CDATA[Ask the reviewers for the release date. When they confirm it, add the date to the source stream.]]>
</self_instruction>
```

The instruction wakes an idle stream or enters the next context refresh of a running stream through the ordinary input scheduler. It is not sent or displayed as a chat message on the external channel.

## Event triggers

Run `npm run db:update` before starting this version (schema 20). `trigger_create` watches future persisted `input_*` events on an existing stream of the same agent. The current conversation becomes the destination automatically; calendar and delegated task streams cannot be destinations. For example, to watch replies from Paul in a Matrix room:

```json
{"watchedChannel":"matrix","watchedStreamId":"!room:example.org","eventType":"input_message","filters":{"senderId":"@paul:example.org","parentMessageId":"$original"},"description":"Surveiller les réponses de Paul"}
```

Filters are combined with AND. `senderId`, `messageId` and `parentMessageId` match exactly; `textContains` matches a case-insensitive substring of a text payload; `data` matches fields in a structured payload, such as `{"reactionKey":"👍"}`. `expiresAt` optionally stops future matches at a timestamp with time zone. `trigger_list` shows this agent’s triggers, and `trigger_delete` takes their `id`.

Use triggers for explicit monitoring of external input events, not to send messages between the agent's own streams. Internal messages do not match triggers. Delete a trigger when monitoring is no longer needed.

Notifications are persisted as private `<triggerEvent>` entries in the destination’s model context, not displayed as chat messages. Each includes a complete copy of the event **as persisted**: content already omitted by the original event’s size limit is not restored, and attachment references do not transfer the files. The agent normally wakes through the destination input; set `wakeUp: false` to save the notification without requesting a turn. Internal notifications do not trigger other watches.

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

The agent estimates the complete model input, including the tool declarations and closing instruction. Compression starts above 95% of the window, targets 75%, and respects a generation reserve of at least 5% (or the configured output token limit, if larger). The final request is measured again after compression and is not sent if it still exceeds the estimated input budget.

## On-demand skills

Register a skill with `agent.registerSkill(skill, { loadOnDemand: true })` to keep it out of the initial system prompt and tool list. The catalogue searches skill names, descriptions and statically available tool metadata. Use a description with specific keywords, such as `extract text from a PDF`.

1. Call `agent_skill_search` with `{"query":"extract text from a PDF"}`.
2. Call `agent_skill_load` with the exact `skillName` from the search results. Its response contains the skill prompt and complete tool definitions, including their parameter schemas.
3. In the next tool round, call `agent_skill_tool_call` with the exact tool name and its argument object. For example: `{"toolName":"example_lookup","arguments":{"query":"annual report"}}`. Keep calling permanent tools directly.

Call `agent_skill_search` with `{}` to list all on-demand skills in name order without loading them. Both listing and search return up to 20 skills per page, with descriptions capped at 400 characters each. If the response includes `nextOffset`, pass it as `offset` with the same `query` (or still omit `query` for listing). If `nextOffset` is absent, there are no more results.

Loading does not change the system prompt or the declared tools. An on-demand skill can only be called in a stream whose active history still contains its load result. If compression removes it, call `agent_skill_load` again. The former name `load_skill` is recognized only in existing history. If the provider delivers a direct call to a loaded, undeclared tool, Agent Smith redirects it to the dispatcher and logs the model, tool name and call ID.

Tool arguments are checked with JSON Schema 2020-12 (the default dialect of MCP 2025-11-25), including standard formats such as `uuid`. Validators are cached per parameter schema. Skills keep their existing execution and authorization checks.

When validation identifies a bad parameter, the tool error names it and explains how to retry: supply a valid value for a required parameter, or omit an optional parameter if the schema allows it. Skill handlers can use `_invalidToolArgument(toolName, parameter, reason)` for checks performed during execution. Failures that do not identify a bad parameter keep their normal error message.
