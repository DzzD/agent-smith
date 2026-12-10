/**
 * This file is part of the Agent Smith project.
 * Copyright (c) 2026 Bruno Augier (DzzD).
 * Licensed under the MIT License.
 */
import { AgentSkill } from '../../AgentSkill.js';
import { AgentUtils } from '../../AgentUtils.js';

export class LazyLoadSkill extends AgentSkill
{
  static #pageSize = 20;

  processToolData(toolName)
  {
    return toolName === 'agent_skill_search';
  }

  constructor()
  {
    super();

    this.description = 'Discovers, loads, and calls on-demand skills without changing the declared tools.';

    this.tools = [
      {
        type: 'function',
        name: 'agent_skill_search',
        description: 'Searches or lists on-demand skills without loading them.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Use specific English keywords to search by need, or omit to list all on-demand skills.',
            },
            offset: { type: 'integer', minimum: 0, description: 'Omit for the first page, then use nextOffset with the same query.' },
          },
          required: [],
          additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'agent_skill_load',
        description: 'Loads an on-demand skill by its exact name and returns its prompt and complete tool definitions.',
        parameters: {
          type: 'object',
          properties: {
            skillName: {
              type: 'string',
              description: 'Exact name of the skill to activate.',
            },
          },
          required: ['skillName'],
          additionalProperties: false,
        },
      },
      {
        type: 'function',
        name: 'agent_skill_tool_call',
        strict: false,
        description: 'Calls a tool from a loaded on-demand skill. Pass the exact tool name and its arguments as a JSON object.',
        parameters: {
          type: 'object',
          properties: {
            toolName: { type: 'string', description: 'Exact name from the agent_skill_load response.' },
            arguments: { type: 'object', additionalProperties: true, description: 'Arguments matching that tool’s parameter schema.' },
          },
          required: ['toolName', 'arguments'],
          additionalProperties: false,
        },
      },
    ];
  }

  get usage()
  {
    return `
Rules:
- If no declared tool meets the need, look in the <lazyload> catalogue and pass the exact skill name to agent_skill_load.
- If the catalogue does not clearly identify a match, use agent_skill_search to search skill and tool metadata.
- To list all on-demand skills, call agent_skill_search without a query. Pass nextOffset as offset to continue any listing or search.
- In the next tool round after agent_skill_load returns, follow its prompt and use its tool definitions to build the arguments.
- Never call an on-demand skill tool directly, even if its prompt says to do so. Always use agent_skill_tool_call.
- Example: call agent_skill_tool_call with {"toolName":"example_lookup","arguments":{"query":"annual report"}}.
- Keep calling permanent tools directly. Reload an on-demand skill if its load result is no longer in this conversation's context.
`;
  }

  getHumanReadableToolAction(toolName, args = {})
  {
    if (toolName === 'agent_skill_search')
    {
      return '🔎 searching skills';
    }

    if (toolName === 'agent_skill_load')
    {
      const skillName = AgentUtils.stringStrimLeft(args?.skillName, 64);
      return skillName ? `🧩 loading skill ${skillName}` : '🧩 loading skill';
    }

    return super.getHumanReadableToolAction(toolName, args);
  }

  agent_skill_search({ query, offset = 0 })
  {
    const queryTerms = query === undefined ? [] : [...new Set(this.#searchTerms(query))];
    const matches = [];

    for (const skill of this.agent.skills.values())
    {
      if (!this.agent.isSkillLoadOnDemand(skill))
      {
        continue;
      }

      const description = skill.description ?? '';
      let score = 0;
      if (query !== undefined)
      {
        const nameTerms = new Set(this.#searchTerms(skill.name));
        const metadata = [description, ...skill.tools.flatMap(({ name, description }) => [name, description])].join(' ');
        const metadataTerms = new Set(this.#searchTerms(metadata));
        score = queryTerms.reduce((total, term) => total + (nameTerms.has(term) ? 3 : Number(metadataTerms.has(term))), 0);
      }

      if (query === undefined || score > 0)
      {
        matches.push({ skillName: skill.name, description, score });
      }
    }

    const end = offset + LazyLoadSkill.#pageSize;
    const skills = matches.sort((a, b) => b.score - a.score || a.skillName.localeCompare(b.skillName))
      .slice(offset, end)
      .map(({ skillName, description }) => ({ skillName, description: AgentUtils.stringStrimLeft(description.trim(), 400) }));
    return { skills, ...(end < matches.length ? { nextOffset: end } : {}) };
  }

  #searchTerms(text)
  {
    return (text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
      .map((term) => term.length > 3 ? term.replace(/s$/, '') : term)
      .filter((term) => term.length > 1 && !/^(an|and|can|for|from|into|of|on|or|the|to|use|with|skill|tool|provide)$/.test(term));
  }

  async agent_skill_load({ skillName }, context)
  {
    const { streamId, agentInput, loadedSkillNames } = context;
    const skill = this.agent.skills.get(skillName);

    if (!this.agent.isSkillLoadOnDemand(skill))
    {
      throw new Error(`Unknown on-demand skill: ${skillName}. Use agent_skill_search to find one.`);
    }

    const skillStreamId = skill.getRuntimeStreamId(streamId, agentInput);
    const loaded = loadedSkillNames ?? this.agent.getLoadedSkillNames({
      conversationMessages: await this.agent.buildStreamEventsPrompt(streamId, agentInput),
    });
    const alreadyLoaded = skill.isLoaded(loaded, skillStreamId);

    if (!alreadyLoaded)
    {
      const result = await skill.load(context);

      if (result?.ok === false || !skill.isInitialized(skillStreamId))
      {
        throw new Error(`Could not load skill "${skillName}"${result?.error ? `: ${result.error}` : '.'}`);
      }
    }

    return {
      skillName,
      status: alreadyLoaded ? 'already_loaded' : 'loaded',
      content: skill.buildSkillNode({ loadOnDemand: true, streamId: skillStreamId }).trim(),
      tools: skill.getTools(skillStreamId),
    };
  }

  async agent_skill_tool_call({ toolName, arguments: args }, context)
  {
    const { streamId, agentInput, loadedSkillNames } = context;
    const loaded = loadedSkillNames ?? this.agent.getLoadedSkillNames({
      conversationMessages: await this.agent.buildStreamEventsPrompt(streamId, agentInput),
    });
    const target = this.agent.findLoadedSkillTool(toolName, loaded, streamId, agentInput);

    if (!target)
    {
      throw new Error(`Unknown or inactive on-demand tool: ${toolName}. Load its skill with agent_skill_load before calling it.`);
    }

    return await target.execute(toolName, args, context);
  }
}