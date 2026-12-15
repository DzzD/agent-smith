import { AdminPopup } from '../base/AdminPopup.js';

export class ProfilePopup extends AdminPopup
{
  static appcoreClass = 'components.profile.profile-popup';
  static appcoreCss = 'components.profile.profile-popup';

  async onLoad()
  {
    await super.onLoad();
    this.find('form').addEventListener('submit', event => this.save(event));
    this.find('[data-logout]').addEventListener('click', () => this.logout());
  }

  showPopup(trigger)
  {
    const form = this.find('form');
    const { login, displayName } = this.sharedData.user;
    form.reset();
    form.elements.login.value = login;
    form.elements.displayName.value = displayName ?? login;
    this.find('[data-message]').textContent = '';
    return super.showPopup(trigger);
  }

  async save(event)
  {
    event.preventDefault();
    const form = event.currentTarget;
    const save = form.querySelector('[type="submit"]');
    const logout = this.find('[data-logout]');
    const message = this.find('[data-message]');
    message.textContent = '';
    save.disabled = logout.disabled = true;
    try
    {
      await this.sharedData.updateProfile({
        displayName: form.elements.displayName.value,
        currentPassword: form.elements.currentPassword.value,
        password: form.elements.password.value,
      });
      form.reset();
      await this.close();
    }
    catch (error)
    {
      message.textContent = error.message;
    }
    finally
    {
      save.disabled = logout.disabled = false;
    }
  }

  async logout()
  {
    const button = this.find('[data-logout]');
    button.disabled = true;
    try
    {
      await this.sharedData.logout();
    }
    catch (error)
    {
      this.find('[data-message]').textContent = error.message;
    }
    finally
    {
      button.disabled = false;
    }
  }

  close()
  {
    this.find('form').reset();
    return super.close();
  }
}
