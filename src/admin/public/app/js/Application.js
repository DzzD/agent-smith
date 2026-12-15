import { CoreApplication } from '../../core/js/CoreApplication.js';

export class Application extends CoreApplication
{
  async onLoad()
  {
    this.data.addEventListener('session', () => this.updateSession());
    this.node.addEventListener('open-account-popup', ({ detail: { name, trigger } }) =>
    {
      if (!this.data.user || (name === 'users' && !this.data.user.is_admin)) return;
      this.getChild(`::${name}`).showPopup(trigger);
    });
    this.node.addEventListener('connect-agent', ({ detail: trigger }) =>
    {
      if (this.data.user?.is_admin) this.getChild('::connect').showPopup(trigger);
    });
    this.node.addEventListener('agent-reconnected', ({ detail: uuid }) =>
    {
      const information = this.getChild('::information');
      if (!information.node.hidden && this.data.agent?.uuid === uuid) information.activate(this.data.agent);
    });
    this.getChild('::connect').node.addEventListener('connected-agent', ({ detail: uuid }) =>
    {
      const connected = this.data.agents.find(agent => agent.uuid === uuid);
      const screen = this.data.agent && connected?.known !== false ? this.data.screen : 'information';
      const route = `#/agents/${uuid}/${screen}`;
      if (location.hash === route) this.onUrlChange();
      else location.hash = route;
    });
    await super.onLoad();
    try
    {
      await this.data.restoreSession();
    }
    catch (error)
    {
      const notice = this.find('[data-startup-message]');
      notice.hidden = false;
      notice.textContent = error.message;
    }
    this.updateSession();
  }

  updateSession()
  {
    const connected = Boolean(this.data.user);
    this.find('[data-console]').hidden = !connected;
    this.getChild('::login').node.hidden = connected;
    if (connected) this.find('[data-startup-message]').hidden = true;
    else
    {
      this.getChild('::profile').close();
      this.getChild('::users').close();
      this.getChild('::editor').close();
      this.getChild('::connect').close();
    }
    this.onUrlChange();
  }

  onPath(uri)
  {
    const match = /^\/agents\/([a-f0-9-]+)\/(configuration|information)$/i.exec(uri);
    const agent = match ? this.data.agents.find(item => item.uuid === match[1]) : null;
    let page = match?.[2].toLowerCase();
    if (agent?.known === false && page === 'configuration')
    {
      page = 'information';
      history.replaceState(history.state, '', `#/agents/${agent.uuid}/information`);
    }
    const config = this.getChild('::config');
    const information = this.getChild('::information');
    const showInformation = Boolean(this.data.user && agent && page === 'information');
    information.node.hidden = !showInformation;
    config.node.hidden = !this.data.user || showInformation;
    if (showInformation) information.activate(agent);
    else information.deactivate();
    if (config.node.hidden) config.deactivate();
    else config.activate(agent);
  }

  async registerServiceWorker()
  {
    return null;
  }
}

await Application.boot();
