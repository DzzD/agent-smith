import { AgentAccount } from '../db/models/AgentAccount.js';
import { Server } from './Server.js';

export class AgentHttpServer extends Server
{
  #agent;
  #host;
  #port;
  #accounts;
  #accepting = false;
  #upgradeServices = new Map();

  constructor(agent, { host, port, accounts = AgentAccount })
  {
    // Each service owns body parsing and its request size limits.
    super({ json: { type: () => false } });
    if (!Number.isInteger(port) || port < 0 || port > 65535)
    {
      throw new RangeError('AGENT_API_PORT must be an integer between 0 and 65535.');
    }
    this.#agent = agent;
    this.#host = host;
    this.#port = port;
    this.#accounts = accounts;
    this.appName = agent.name;
    this.application.set('case sensitive routing', true);
    this.application.disable('x-powered-by');
  }

  registerService(component)
  {
    this.registerServerComponent(component);
    if (component.handleUpgrade)
    {
      this.#upgradeServices.set(component.path, component);
      return;
    }
    this.application.use(component.path, async (request, response) =>
    {
      if (!this.#accepting) return response.status(503).end();
      const origin = request.headers.origin;
      try
      {
        if (component.isEnabled && !await component.isEnabled())
        {
          return response.set('Cache-Control', 'no-store').set('X-Smith-Service-Status', 'disabled').sendStatus(404);
        }
        if (origin && !component.acceptsOrigin?.(origin)) return this.#deny(response);

        const account = await this.#authenticate(request, component.permission);
        if (!account) return this.#deny(response);
        if (!this.#accepting) return response.status(503).end();
        await component.handle(request, response, account);
      }
      catch (error)
      {
        console.error('[AgentHttpServer] Request failed:', error);
        if (response.headersSent) response.destroy();
        else if (!response.destroyed) response.status(500).set('Cache-Control', 'no-store').json({ error: 'Erreur interne d’Agent Smith.' });
      }
    });
  }

  async start()
  {
    const ready = super.start(this.#host, this.#port);
    this.httpServer.requestTimeout = 10_000;
    if (this.#upgradeServices.size)
    {
      this.httpServer.on('upgrade', (request, socket, head) => this.#upgrade(request, socket, head));
    }
    try
    {
      await ready;
      this.#accepting = true;
    }
    catch (error)
    {
      if (this.httpServer.listening) await super.stop();
      throw error;
    }
  }

  async stop()
  {
    this.#accepting = false;
    await super.stop();
  }

  async #authenticate(request, permission)
  {
    const { authorization, 'x-smith-login': login } = request.headers;
    const token = /^Bearer ([a-f0-9]{64})$/i.exec(authorization ?? '')?.[1];
    if (!token || !AgentAccount.isValidLogin(login)) return null;
    const account = await this.#accounts.authenticate(this.#agent.agentUid, login, AgentAccount.hashToken(token));
    return account?.permissions?.includes(permission) ? account : null;
  }

  async #upgrade(request, socket, head)
  {
    const ignoreSocketError = () => socket.destroy();
    socket.on('error', ignoreSocketError);
    const deadline = setTimeout(() => socket.destroy(), 5000);
    deadline.unref();
    const reject = (status) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    try
    {
      const component = this.#upgradeServices.get(request.url);
      if (!component) return reject('404 Not Found');
      if (!this.#accepting) return reject('503 Service Unavailable');
      const { origin } = request.headers;
      if (origin && !component.acceptsOrigin?.(origin)) return reject('403 Forbidden');
      const authenticate = () => this.#authenticate(request, component.permission);
      const account = await authenticate();
      if (socket.destroyed) return;
      if (!account) return reject('403 Forbidden');
      if (!this.#accepting) return reject('503 Service Unavailable');
      component.handleUpgrade(request, socket, head, account, authenticate);
    }
    catch (error)
    {
      console.error('[AgentHttpServer] Upgrade failed:', error);
      socket.destroy();
    }
    finally
    {
      clearTimeout(deadline);
    }
  }

  #deny(response)
  {
    return response.status(403).set('Cache-Control', 'no-store').json({ error: 'Accès refusé. Vérifie le login, le token et les droits.' });
  }
}
