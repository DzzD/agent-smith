import { AgentConfig } from '../../../AgentConfig.js';
import { DbQueryAgentConfig } from '../../../app/db/queries/DbQueryAgentConfig.js';

export class DbQueryAdminAgentConfig extends DbQueryAgentConfig
{
  constructor()
  {
    super({ includeGroups: true });
  }

  async list(agentUuid)
  {
    const rows = await super.list(agentUuid);
    return rows.map(({ key, description, value, source, is_global, global_value, has_global_value, group_key, group_label, group_order }) =>
    {
      const secret = AgentConfig.isSecret(key);
      return {
        key, description, source, secret,
        group: group_key ? { key: group_key, label: group_label, displayOrder: group_order } : null,
        isAgentApi: DbQueryAgentConfig.agentApiKeys.includes(key),
        type: AgentConfig.getType(key),
        value: secret ? null : value,
        isGlobal: is_global,
        globalValue: secret ? null : global_value,
        hasGlobalValue: has_global_value,
      };
    });
  }
}
