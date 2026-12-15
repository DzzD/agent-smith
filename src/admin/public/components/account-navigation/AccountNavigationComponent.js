import { Component } from '../../app/js/Component.js';

export class AccountNavigationComponent extends Component
{
  static appcoreClass = 'components.account-navigation.account-navigation-component';
  static appcoreCss = 'components.account-navigation.account-navigation-component';

  async onLoad()
  {
    await super.onLoad();
    this.subscribe('session', () =>
    {
      this.find('[data-account-popup="users"]').hidden = !this.sharedData.user?.is_admin;
    });
    this.node.addEventListener('click', event =>
    {
      const trigger = event.target.closest('[data-account-popup]');
      if (!trigger) return;
      this.node.dispatchEvent(new CustomEvent('open-account-popup', {
        bubbles: true,
        detail: { name: trigger.dataset.accountPopup, trigger },
      }));
    });
  }
}
