import { AdminPopup } from '../base/AdminPopup.js';

export class AgentConnectPopup extends AdminPopup
{
  async onLoad()
  {
    await super.onLoad();
    this.find('form').addEventListener('submit', event => this.connect(event));
  }

  showPopup(trigger)
  {
    this.find('form').reset();
    this.find('[data-message]').textContent = '';
    return super.showPopup(trigger);
  }

  async connect(event)
  {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    const message = this.find('[data-message]');
    message.textContent = '';
    button.disabled = true;
    try
    {
      const uuid = await this.sharedData.connectAgent({
        endpoint: form.elements.endpoint.value.trim(), login: form.elements.login.value.trim(),
        token: form.elements.token.value.trim(),
      });
      form.reset();
      await this.close();
      this.node.dispatchEvent(new CustomEvent('connected-agent', { detail: uuid }));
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
