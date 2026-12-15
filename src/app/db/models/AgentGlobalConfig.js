import { CoreAgentGlobalConfig } from '../../../core/db/models/CoreAgentGlobalConfig.js';

export class AgentGlobalConfig extends CoreAgentGlobalConfig
{
  constructor(connectionUid = null)
  {
    super(connectionUid);
    delete this._fields.description;
  }

  get key()
  {
    return this._key;
  }

  get value()
  {
    return this._value;
  }

  async describe(key, description)
  {
    await this.executeStatement(`WITH setting AS (
        INSERT INTO public.config_setting (key, description) VALUES ($1, $2)
        ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description
        RETURNING key
      )
      INSERT INTO public.global_config (key) SELECT key FROM setting ON CONFLICT (key) DO NOTHING`, [key, description]);
  }

  async setValue(key, value)
  {
    const rows = await this.executeStatement('UPDATE public.global_config SET value = $2::jsonb WHERE key = $1 RETURNING key',
      [key, value === undefined ? null : JSON.stringify(value)]);
    return rows.length > 0;
  }

  async set(key, description, value)
  {
    await this.executeStatement(`WITH setting AS (
        INSERT INTO public.config_setting (key, description) VALUES ($1, $2)
        ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description
        RETURNING key
      )
      INSERT INTO public.global_config (key, value)
      SELECT key, $3::jsonb FROM setting ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, description, value === undefined ? null : JSON.stringify(value)]);
  }

  async remove(key)
  {
    await this.executeStatement('DELETE FROM public.global_config WHERE key = $1', [key]);
  }
}
