import { AdminPopup } from '../base/AdminPopup.js';

export class UsersPopup extends AdminPopup
{
  static appcoreClass = 'components.users.users-popup';
  static appcoreCss = 'components.users.users-popup';
  #opening = null;

  get usersScreen()
  {
    return this.getChild('::user-list');
  }

  async showPopup(trigger)
  {
    if (this.node.open || this.#opening) return;
    const opening = Symbol();
    this.#opening = opening;
    try
    {
      await this.usersScreen.prepare();
      if (this.#opening === opening && this.sharedData.user?.is_admin) await super.showPopup(trigger);
    }
    finally
    {
      if (this.#opening === opening) this.#opening = null;
    }
  }

  close()
  {
    this.#opening = null;
    this.usersScreen.deactivate();
    this.usersScreen.reset();
    return super.close();
  }
}
