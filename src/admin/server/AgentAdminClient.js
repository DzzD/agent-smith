export class AgentAdminClient
{
  #token;

  constructor({ endpoint, login, access_token: token }, uuid = null)
  {
    this.endpoint = endpoint;
    this.login = login;
    this.#token = token;
    this.uuid = uuid;
  }

  async request(path, { method = 'GET', body } = {})
  {
    const url = `${this.endpoint}/agent-admin/${path}`;
    const headers = { Authorization: `Bearer ${this.#token}`, 'X-Smith-Login': this.login };
    if (this.uuid) headers['X-Smith-Agent-UUID'] = this.uuid;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let response;
    try
    {
      response = await fetch(url, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error', signal: AbortSignal.timeout(5000),
      });
    }
    catch
    {
      throw Object.assign(new Error('Unable to reach the agent.'), { agentStatus: 502 });
    }
    const agentUuid = response.headers.get('x-smith-agent-uuid');
    const identityMismatch = response.ok && this.uuid && agentUuid !== this.uuid;
    if (!response.ok || identityMismatch)
    {
      await response.body?.cancel();
      let error = `The agent returned HTTP ${response.status}.`;
      if (response.status === 403) error = 'The agent denied access.';
      else if (response.status === 409 || (identityMismatch && agentUuid)) error = 'The agent identity has changed.';
      else if (response.status === 404 && response.headers.get('x-smith-service-status') === 'disabled')
      {
        error = 'The agent is running with its administration API disabled. Enable AGENT_ADMIN_API_ENABLED in Agent : API.';
      }
      else if (path === 'information' && !agentUuid && (response.status === 404 || identityMismatch))
      {
        error = `The administration API was not found at ${url} (HTTP ${response.status}). Check AGENT_API_PUBLIC_URL and AGENT_ADMIN_API_ENABLED.`;
      }
      const agentStatus = [400, 403, 404, 409, 413].includes(response.status) ? response.status : 502;
      throw Object.assign(new Error(error), { agentStatus });
    }
    return response;
  }

  async read(response, limit)
  {
    const chunks = [];
    let bytes = 0;
    try
    {
      for await (const chunk of response.body)
      {
        bytes += chunk.byteLength;
        if (bytes > limit) throw new Error('Agent response too large');
        chunks.push(chunk);
      }
    }
    catch
    {
      throw Object.assign(new Error('The agent response was incomplete or too large.'), { agentStatus: 502 });
    }
    return Buffer.concat(chunks, bytes);
  }

  async json(path)
  {
    const payload = await this.read(await this.request(path), 8 * 1024 * 1024);
    try { return JSON.parse(payload.toString('utf8')); }
    catch { throw Object.assign(new Error('Invalid response from the agent.'), { agentStatus: 502 }); }
  }
}
