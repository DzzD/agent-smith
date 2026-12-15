import { Component } from '../../app/js/Component.js';

export class NavigationComponent extends Component
{
  static appcoreClass = 'components.navigation.navigation-component';
  static appcoreCss = 'components.navigation.navigation-component';

  async onLoad()
  {
    await super.onLoad();
    const connect = this.find('[data-connect]');
    connect.addEventListener('click', () => this.node.dispatchEvent(new CustomEvent('connect-agent', { bubbles: true, detail: connect })));
    this.subscribe('session', () => { connect.hidden = !this.sharedData.user?.is_admin; });
    this.subscribe('navigation', () =>
    {
      this.find('[data-global]').setAttribute('aria-current', this.sharedData.screen === 'configuration' && !this.sharedData.agent ? 'page' : 'false');
    });
  }
}
