import { ServerComponent } from '../ServerComponent.js';

export class BrowserExtensionServerComponent extends ServerComponent
{
  path = '/browser-extension';
  permission = 'browser-extension:use';
  #client;
  #isEnabled;

  constructor(client, isEnabled)
  {
    super();
    this.#client = client;
    this.#isEnabled = isEnabled;
  }

  acceptsOrigin(origin)
  {
    return /^chrome-extension:\/\/[a-p]{32}$/.test(origin) || /^moz-extension:\/\/[a-z0-9-]+$/i.test(origin);
  }

  async handle(request, response, account)
  {
    if (this.#isEnabled && !await this.#isEnabled()) return response.status(404).end();
    try
    {
      await this.#client.handle(request, response, account);
    }
    catch (error)
    {
      if (error.message !== 'Unknown channel uid: browser_extension.' || response.headersSent) throw error;
      response.status(503).set('Cache-Control', 'no-store').json({
        error: 'Canal browser extension absent de la base Agent Smith. Lance npm run db:update dans agent-smith.',
      });
    }
  }

  async stop()
  {
    this.#client.stop();
  }
}
