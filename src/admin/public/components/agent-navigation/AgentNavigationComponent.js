import { Component } from '../../app/js/Component.js';
import { updateAgentConnectionIcon } from '../../js/agentConnectionStatus.js';

export class AgentNavigationComponent extends Component
{
  static appcoreClass = 'components.agent-navigation.agent-navigation-component';
  static appcoreCss = 'components.agent-navigation.agent-navigation-component';
  #moving = false;
  #connecting = new Set();

  async onLoad()
  {
    await super.onLoad();
    this.subscribe('navigation', () => this.updateNavigation());
    this.subscribe('session', () => this.render());
    this.subscribe('agents', () => this.render());
    this.subscribe('agent-status', () => this.updateConnectionIcons());
    this.render();
  }

  updateConnectionIcons()
  {
    for (const icon of this.node.querySelectorAll('[data-agent-connection]'))
    {
      this.updateConnectionIcon(icon);
    }
  }

  updateConnectionIcon(icon)
  {
    const uuid = icon.dataset.agentConnection;
    const connected = this.sharedData.isAgentConnected(uuid);
    const state = updateAgentConnectionIcon(icon, connected);
    const button = icon.closest('[data-connect-agent]');
    if (!button) return;
    const connecting = this.#connecting.has(uuid);
    const label = connected ? `${button.dataset.agentName}: ${state}` :
      `${connecting ? 'Connecting to' : 'Connect to'} ${button.dataset.agentName}`;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-disabled', String(connected || connecting));
    button.tabIndex = connected ? -1 : 0;
    icon.removeAttribute('title');
  }

  connectionControl(agent)
  {
    const icon = document.createElement('span');
    icon.dataset.agentConnection = agent.uuid;
    if (!this.sharedData.user?.is_admin || agent.known !== true)
    {
      this.updateConnectionIcon(icon);
      return icon;
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.connectAgent = '';
    button.dataset.agentName = agent.name || agent.uid;
    icon.setAttribute('aria-hidden', 'true');
    button.append(icon);
    this.updateConnectionIcon(icon);
    button.addEventListener('click', () => this.connect(agent));
    return button;
  }

  async connect(agent)
  {
    const { uuid, name, uid } = agent;
    if (this.#connecting.has(uuid) || this.sharedData.isAgentConnected(uuid)) return;
    const message = this.find('[data-agent-error]');
    message.textContent = '';
    this.#connecting.add(uuid);
    this.updateConnectionIcons();
    try
    {
      await this.sharedData.connectAgent({ agentUuid: uuid });
      this.node.dispatchEvent(new CustomEvent('agent-reconnected', { bubbles: true, detail: uuid }));
    }
    catch (error)
    {
      message.textContent = `${name || uid}: ${error.message}`;
    }
    finally
    {
      this.#connecting.delete(uuid);
      this.updateConnectionIcons();
    }
  }

  render()
  {
    const list = this.find('[data-agents]');
    list.replaceChildren();
    const agents = this.sharedData.agents;
    for (const [index, agent] of agents.entries())
    {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.className = 'nav-link agent-link';
      const identity = document.createElement('span');
      identity.className = 'agent-identity';
      const name = document.createElement('span');
      name.className = 'agent-name';
      name.textContent = agent.name || agent.uid;
      const avatar = document.createElement('img');
      avatar.className = 'agent-list-avatar';
      avatar.alt = '';
      const defaultAvatar = 'assets/agent-avatar-default.svg';
      const avatarUrl = this.sharedData.agentAvatarUrl(agent);
      if (avatarUrl)
      {
        avatar.addEventListener('error', () =>
        {
          avatar.src = defaultAvatar;
        }, { once: true });
      }
      avatar.src = avatarUrl || defaultAvatar;
      link.append(avatar, name);
      identity.append(link, this.connectionControl(agent));
      const heading = document.createElement('div');
      heading.className = 'agent-row';
      heading.append(identity);
      if (this.sharedData.user?.is_admin)
      {
        const order = document.createElement('div');
        order.className = 'agent-order';
        order.append(this.orderButton(agent, 'up', index === 0), this.orderButton(agent, 'down', index === agents.length - 1));
        heading.append(order);
      }
      const subMenu = document.createElement('ul');
      subMenu.className = 'agent-submenu';
      for (const [page, label, iconName] of [['information', 'Information', 'info'], ['configuration', 'Configuration', 'settings']])
      {
        const subItem = document.createElement('li');
        const disabled = page === 'configuration' && agent.known === false;
        const pageLink = document.createElement(disabled ? 'span' : 'a');
        pageLink.className = 'nav-link';
        const icon = document.createElement('img');
        icon.className = 'button-icon';
        icon.src = `core/assets/icons/feather/${iconName}.svg`;
        icon.alt = '';
        pageLink.append(icon, label);
        if (disabled)
        {
          pageLink.setAttribute('role', 'link');
          pageLink.setAttribute('aria-disabled', 'true');
          pageLink.title = 'Only available for registered agents';
        }
        else
        {
          pageLink.href = `#/agents/${agent.uuid}/${page}`;
          pageLink.dataset.page = page;
        }
        subItem.append(pageLink);
        subMenu.append(subItem);
      }
      item.append(heading, subMenu);
      list.append(item);
    }
    if (!list.childElementCount)
    {
      const item = document.createElement('li');
      item.textContent = 'No agents registered';
      item.className = 'no-agents';
      list.append(item);
    }
    this.updateNavigation();
  }

  updateNavigation()
  {
    const list = this.find('[data-agents]');
    const { agents, agent: activeAgent, screen } = this.sharedData;
    for (const [index, agent] of agents.entries())
    {
      const item = list.children[index];
      const current = activeAgent?.uuid === agent.uuid;
      const link = item.querySelector('.agent-link');
      link.href = `#/agents/${agent.uuid}/${agent.known === false ? 'information' : screen}`;
      link.setAttribute('aria-expanded', String(current));
      const subMenu = item.querySelector('.agent-submenu');
      subMenu.hidden = !current;
      for (const pageLink of subMenu.querySelectorAll('[data-page]'))
      {
        if (current && pageLink.dataset.page === screen) pageLink.setAttribute('aria-current', 'page');
        else pageLink.removeAttribute('aria-current');
      }
    }
  }

  orderButton(agent, direction, boundary)
  {
    const button = document.createElement('button');
    const label = direction === 'up' ? 'Move up' : 'Move down';
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', `${label} ${agent.name || agent.uid}`);
    button.disabled = boundary || this.#moving;
    const icon = document.createElement('img');
    icon.src = `core/assets/icons/feather/arrow-${direction}.svg`;
    icon.alt = '';
    button.append(icon);
    button.addEventListener('click', async () =>
    {
      const message = this.find('[data-agent-error]');
      if (this.#moving) return;
      this.#moving = true;
      message.textContent = '';
      try { await this.sharedData.moveAgent(agent.uuid, direction); }
      catch (error) { message.textContent = error.message; }
      finally
      {
        this.#moving = false;
        this.render();
      }
    });
    return button;
  }
}
