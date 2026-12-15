import { Server } from '../../app/server/Server.js';
import { AdminAuthServerComponent } from './components/AdminAuthServerComponent.js';
import { AdminAgentServerComponent } from './components/AdminAgentServerComponent.js';
import { AdminConfigServerComponent } from './components/AdminConfigServerComponent.js';
import { AdminStaticServerComponent } from './components/AdminStaticServerComponent.js';
import { AdminUsersServerComponent } from './components/AdminUsersServerComponent.js';

export class AdminServer extends Server
{
  constructor()
  {
    super({ json: { type: () => false } });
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
