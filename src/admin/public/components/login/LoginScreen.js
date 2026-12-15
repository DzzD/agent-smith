import { AdminScreen } from '../base/AdminScreen.js';

export class LoginScreen extends AdminScreen
{
  static appcoreClass = 'components.login.login-screen';
  static appcoreCss = 'components.login.login-screen';

  async onLoad()
  {
    await super.onLoad();
    this.find('form').addEventListener('submit', event => this.submit(event));
  }

  async submit(event)
  {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    const message = this.find('[data-message]');
    const values = new FormData(form);
    button.disabled = true;
    message.textContent = '';
    try
    {
      await this.sharedData.login(values.get('login'), values.get('password'));
      form.reset();
    }
    catch (error)
    {
      message.textContent = error.message;
    }
    finally
    {
      button.disabled = false;
    }
  }
}
