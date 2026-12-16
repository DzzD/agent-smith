import { CoreAgentConfigSetting } from '../../../core/db/models/CoreAgentConfigSetting.js';

export class AgentConfigSetting extends CoreAgentConfigSetting
{
  async ensure(key, description, updateDescription = false)
  {
    await this.search('key = $1 FOR UPDATE', [key]);
    const exists = await this.next();
    if (exists && !updateDescription) return;
    this.key = key;
    this.description = description;
    await this.save(!exists);
  }
}
