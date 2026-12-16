import { createHmac } from 'node:crypto';
import { AgentAccount } from '../../app/db/models/AgentAccount.js';
import { DbQueryAdminLocalAgents } from '../db/queries/DbQueryAdminLocalAgents.js';

export class AdminLocalAgents
{
  #secret;
  #login = 'smith-admin-console';

  constructor(secret = process.env.AGENT_ADMIN_CONNECTION_SECRET)
  {
    this.#secret = /^[a-f0-9]{64}$/i.test(secret ?? '') ? Buffer.from(secret, 'hex') : null;
  }

  static endpoint(value)
  {
    const url = typeof value === 'string' ? URL.parse(value) : null;
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;
    return url.href.replace(/\/+$/, '');
  }

  #token(uuid)
  {
    return createHmac('sha256', this.#secret).update(`agent-smith:admin-console:${uuid}`).digest('hex');
  }

  async list(uuid = null)
  {
    if (!this.#secret) return [];
    const agents = await new DbQueryAdminLocalAgents().list(this.#login, uuid);
    return agents.flatMap(({ agent_uuid, endpoint, token_hash }) =>
    {
      const base = AdminLocalAgents.endpoint(endpoint);
      const token = this.#token(agent_uuid);
      if (!base || token_hash !== AgentAccount.hashToken(token)) return [];
      return [{ agent_uuid, endpoint: base, login: this.#login, access_token: token }];
    });
  }

  async connect(uuid)
  {
    if (!this.#secret) throw new TypeError('Configure AGENT_ADMIN_CONNECTION_SECRET in the back-office environment.');
    const [agent] = await new DbQueryAdminLocalAgents().list(this.#login, uuid);
    if (!AdminLocalAgents.endpoint(agent?.endpoint))
    {
      throw new TypeError('Set AGENT_API_PUBLIC_URL in this agent’s database configuration.');
    }
    if (agent.has_admin_override && !agent.admin_enabled)
    {
      throw Object.assign(new Error('AGENT_ADMIN_API_ENABLED is disabled in this agent’s database configuration.'), { agentStatus: 409 });
    }
    const tokenHash = AgentAccount.hashToken(this.#token(uuid));
    if (agent.token_hash !== tokenHash) await new AgentAccount().addConsoleAccount(uuid, this.#login, tokenHash);
    const [connection] = await this.list(uuid);
    if (!connection) throw Object.assign(new Error('The back-office account is revoked or its credentials do not match.'), { agentStatus: 409 });
    return connection;
  }
}
