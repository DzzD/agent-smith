import { AgentAccount } from '../db/models/AgentAccount.js';
import { Server } from './Server.js';

export class AgentHttpServer extends Server
{
  #agent;
  #host;
  #port;
  #accounts;
  #accepting = false;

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

        const { authorization, 'x-smith-login': login } = request.headers;
        const token = /^Bearer ([a-f0-9]{64})$/i.exec(authorization ?? '')?.[1];
        if (!token || !AgentAccount.isValidLogin(login)) return this.#deny(response);
        const account = await this.#accounts.authenticate(this.#agent.agentUid, login, AgentAccount.hashToken(token));
        if (!account?.permissions?.includes(component.permission)) return this.#deny(response);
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

  #deny(response)
  {
    return response.status(403).set('Cache-Control', 'no-store').json({ error: 'Accès refusé. Vérifie le login, le token et les droits.' });
  }
}
