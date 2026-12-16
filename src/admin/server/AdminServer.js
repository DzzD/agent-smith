import { Server } from '../../app/server/Server.js';
import { AdminAuthServerComponent } from './components/AdminAuthServerComponent.js';
import { AdminAgentServerComponent } from './components/AdminAgentServerComponent.js';
import { AdminConfigServerComponent } from './components/AdminConfigServerComponent.js';
import { AdminStaticServerComponent } from './components/AdminStaticServerComponent.js';
import { AdminUsersServerComponent } from './components/AdminUsersServerComponent.js';

export class AdminServer extends Server
{
  constructor({ basePath = '/' } = {})
  {
    super({ json: { type: () => false } });
    if (!/^\/(?:[a-zA-Z0-9_~-][a-zA-Z0-9._~-]*(?:\/[a-zA-Z0-9_~-][a-zA-Z0-9._~-]*)*\/?)?$/.test(basePath))
    {
      throw new TypeError('AGENT_ADMIN_HTTP_BASE_PATH must be an absolute URL path, such as / or /tools/admin.');
    }
    this.basePath = basePath.replace(/\/$/, '');
    this.appName = 'Agent Smith Admin';
    this.application.set('case sensitive routing', true);
    this.application.disable('x-powered-by');
    this.registerServerComponent(new AdminAuthServerComponent());
    this.registerServerComponent(new AdminAgentServerComponent());
    this.registerServerComponent(new AdminConfigServerComponent());
    this.registerServerComponent(new AdminUsersServerComponent());
    this.registerServerComponent(new AdminStaticServerComponent());
  }
}
