export class Data extends EventTarget
{
  user = null;
  agents = [];
  screen = 'configuration';
  agent = null;
  #connectedAgents = new Set();
  #statusController;
  #statusTimer;

  async request(path, { method = 'GET', body, signal } = {})
  {
    const response = await fetch(new URL(`api/${path}`, document.baseURI), {
      method, signal, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Smith-Admin': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok)
    {
      const error = await response.json().catch(() => ({}));
      if (response.status === 401 && this.user) this.setSession(null);
      throw Object.assign(new Error(error.error || `Request failed (${response.status}).`), { status: response.status });
    }
    return response.status === 204 ? undefined : response.json();
  }

  setSession(user, agents = [])
  {
    this.user = user;
    this.agents = agents;
    this.agent = null;
    this.#connectedAgents.clear();
    this.#watchAgentStatus();
    this.dispatchEvent(new Event('session'));
  }

  isAgentConnected(uuid)
  {
    return this.#connectedAgents.has(uuid);
  }

  #watchAgentStatus()
  {
    clearTimeout(this.#statusTimer);
    this.#statusController?.abort();
    if (!this.user) return;
    this.#statusController = new AbortController();
    this.#refreshAgentStatus(this.#statusController.signal);
  }

  async #refreshAgentStatus(signal)
  {
    try
    {
      const connected = await this.request('agents/status', { signal });
      if (signal.aborted) return;
      this.#connectedAgents = new Set(connected);
      this.dispatchEvent(new Event('agent-status'));
    }
    catch
    {
      // Keep the last known status if the console cannot reach its own API.
    }
    finally
    {
      if (!signal.aborted) this.#statusTimer = setTimeout(() => this.#refreshAgentStatus(signal), 15_000);
    }
  }

  setScreen(screen, agent)
  {
    this.screen = screen;
    this.agent = agent;
    this.dispatchEvent(new Event('navigation'));
  }

  setAgents(agents)
  {
    this.agents = agents;
    this.dispatchEvent(new Event('agents'));
  }

  async connectAgent(connection)
  {
    const { uuid, agents } = await this.request('agents/connect', { method: 'POST', body: connection });
    this.#connectedAgents.add(uuid);
    if (!connection.agentUuid) this.setAgents(agents);
    this.dispatchEvent(new Event('agent-status'));
    this.#watchAgentStatus();
    return uuid;
  }

  async moveAgent(uuid, direction)
  {
    try
    {
      this.setAgents(await this.request(`agents/${uuid}/order`, { method: 'PATCH', body: { direction } }));
    }
    catch (error)
    {
      if (error.status === 409) this.setAgents(await this.request('agents'));
      throw error;
    }
  }

  agentInformation(agent, signal)
  {
    return this.request(`agents/${agent.uuid}/information`, { signal });
  }

  agentAvatarUrl(agent)
  {
    return new URL(`api/agents/${agent.uuid}/avatar`, document.baseURI).href;
  }

  async saveAgentAvatar(agent, type, content)
  {
    await this.request(`agents/${agent.uuid}/avatar`, { method: 'PUT', body: { type, content } });
    this.dispatchEvent(new Event('agents'));
  }

  async removeAgentAvatar(agent)
  {
    await this.request(`agents/${agent.uuid}/avatar`, { method: 'DELETE' });
    this.dispatchEvent(new Event('agents'));
  }

  async restoreSession()
  {
    try
    {
      const user = await this.request('session');
      this.setSession(user, await this.request('agents'));
    }
    catch (error)
    {
      if (error.status !== 401) throw error;
    }
  }

  async login(login, password)
  {
    const user = await this.request('session', { method: 'POST', body: { login, password } });
    this.setSession(user, await this.request('agents'));
  }

  async logout()
  {
    await this.request('session', { method: 'DELETE' });
    this.setSession(null);
  }

  async updateProfile(profile)
  {
    this.user = await this.request('profile', { method: 'PATCH', body: profile });
  }

  #configPath(agent)
  {
    return agent ? `agents/${agent.uuid}/config` : 'config';
  }

  async listConfig(agent, signal)
  {
    const rows = await this.request(this.#configPath(agent), { signal });
    const needsGlobalValues = row => row.source === 'agent' && row.hasGlobalValue === undefined;
    if (!agent || !rows.some(needsGlobalValues)) return rows;

    const globals = await this.request('config', { signal });
    const globalByKey = new Map(globals.map(row => [row.key, row]));
    return rows.map(row =>
    {
      if (!needsGlobalValues(row)) return row;
      const global = globalByKey.get(row.key);
      return { ...row, hasGlobalValue: global?.source === 'global', globalValue: global?.value ?? null };
    });
  }

  saveConfig(agent, key, body)
  {
    return this.request(`${this.#configPath(agent)}/${encodeURIComponent(key)}`, { method: 'PUT', body });
  }

  saveGlobalValue(key, value)
  {
    const body = value === undefined ? { unset: true } : { value };
    return this.request(`config/${encodeURIComponent(key)}`, { method: 'PATCH', body });
  }

  resetConfig(agent, key)
  {
    return this.request(`${this.#configPath(agent)}/${encodeURIComponent(key)}`, { method: 'DELETE' });
  }

  removeGlobalSetting(key)
  {
    return this.request(`config/${encodeURIComponent(key)}`, { method: 'DELETE' });
  }

  listConfigGroups()
  {
    return this.request('config-groups');
  }

  createConfigGroup(label)
  {
    return this.request('config-groups', { method: 'POST', body: { label } });
  }

  renameConfigGroup(key, label)
  {
    return this.request(`config-groups/${encodeURIComponent(key)}`, { method: 'PATCH', body: { label } });
  }

  moveConfigGroup(key, direction)
  {
    return this.request(`config-groups/${encodeURIComponent(key)}/order`, { method: 'PATCH', body: { direction } });
  }

  removeConfigGroup(key)
  {
    return this.request(`config-groups/${encodeURIComponent(key)}`, { method: 'DELETE' });
  }

  assignConfigGroup(key, groupKey)
  {
    return this.request(`config/${encodeURIComponent(key)}/group`, { method: 'PUT', body: { groupKey } });
  }

  listUsers(signal)
  {
    return this.request('users', { signal });
  }

  createUser(body)
  {
    return this.request('users', { method: 'POST', body });
  }

  updateUser(uuid, body)
  {
    return this.request(`users/${uuid}`, { method: 'PUT', body });
  }

  deleteUser(uuid)
  {
    return this.request(`users/${uuid}`, { method: 'DELETE' });
  }

  setUserActive(uuid, active)
  {
    return this.request(`users/${uuid}`, { method: 'PATCH', body: { active } });
  }
}
