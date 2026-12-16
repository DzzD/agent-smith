import { randomUUID } from 'node:crypto';
import { DbQueryObject } from '../DbQueryObject.js';
import { AgentAgentConfig } from '../models/AgentAgentConfig.js';
import { AgentConfigSetting } from '../models/AgentConfigSetting.js';
import { AgentGlobalConfig } from '../models/AgentGlobalConfig.js';

export class DbQueryAgentConfig extends DbQueryObject
{
  static agentApiKeys = ['AGENT_API_HOST', 'AGENT_API_PORT', 'AGENT_API_PUBLIC_URL', 'AGENT_ADMIN_API_ENABLED'];
  #includeGroups;

  constructor({ includeGroups = false } = {})
  {
    super('agent_smith', randomUUID());
    this.#includeGroups = includeGroups;
    this.order = includeGroups ? 'group_order NULLS LAST, group_key, setting_order NULLS LAST, key' : 'key';
    // An empty object clears fields on the reused ORM instance when a join has no match.
    this._query = `
      SELECT s.key, to_jsonb(s) AS setting,
        COALESCE(to_jsonb(g), '{}'::jsonb) AS global_config,
        COALESCE(to_jsonb(a), '{}'::jsonb) AS agent_config,
        g.value IS NOT NULL AS has_global_value
        ${includeGroups ? ', s.group_key, c.label AS group_label, c.display_order AS group_order, s.sort_order AS setting_order' : ''}
      FROM public.config_setting s
      LEFT JOIN public.global_config g ON g.key = s.key
      LEFT JOIN public.agent_config a ON a.key = s.key AND a.agent_uuid = $1
      ${includeGroups ? 'LEFT JOIN public.config_group c ON c.key = s.group_key' : ''}
      WHERE g.key IS NOT NULL OR a.key IS NOT NULL
      ${includeGroups ? 'OR ($1::uuid IS NOT NULL AND s.key = ANY($3::text[]))' : ''}
    `;

    this.addDbObject(AgentConfigSetting, 'setting', 'setting');
    this.addDbObject(AgentGlobalConfig, 'globalConfig', 'global_config');
    this.addDbObject(AgentAgentConfig, 'agentConfig', 'agent_config');
  }

  async list(agentUuid, keys = null)
  {
    const rows = [];
    try
    {
      const params = this.#includeGroups ? [agentUuid, keys, DbQueryAgentConfig.agentApiKeys] : [agentUuid, keys];
      await this.search('($2::text[] IS NULL OR key = ANY($2))', params, { order: this.order });
      while (await this.next())
      {
        const hasGlobalValue = this.getFieldValue('has_global_value');
        const hasOverride = this.agentConfig.key != null;
        const globalValue = this.globalConfig.value ?? null;
        const setting = {
          key: this.setting.key,
          description: this.setting.description,
          is_global: this.globalConfig.key != null,
          global_value: globalValue,
          has_global_value: hasGlobalValue,
          value: hasOverride ? this.agentConfig.value : globalValue,
          source: hasOverride ? 'agent' : hasGlobalValue ? 'global' : null,
        };
        if (this.#includeGroups)
        {
          setting.group_key = this.setting.groupKey;
          setting.group_label = this.getFieldValue('group_label');
          setting.group_order = this.getFieldValue('group_order');
          setting.setting_order = this.setting.sortOrder;
        }
        rows.push(setting);
      }
      return rows;
    }
    finally
    {
      this.close();
    }
  }
}
