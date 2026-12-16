import { AdminPopup } from '../base/AdminPopup.js';

export class ConfirmationPopup extends AdminPopup
{
  #resolveConfirmation;

  async onLoad()
  {
    await super.onLoad();
    this.find('.window-close').hidden = true;
    this.find('[data-confirm]').addEventListener('click', () => this.close(true));
    this.node.addEventListener('keydown', event =>
    {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      this.close();
    });
  }

  async confirm(message, trigger)
  {
    if (this.#resolveConfirmation) return false;

    this.find('[data-confirm-message]').textContent = message;
    this.node.setAttribute('aria-label', message);
    const result = new Promise(resolve =>
    {
      this.#resolveConfirmation = resolve;
    });
    await this.showPopup(trigger);
    this.find('[data-cancel]').focus();
    return result;
  }

  async close(confirmed = false)
  {
    await super.close();
    const resolve = this.#resolveConfirmation;
    this.#resolveConfirmation = null;
    resolve?.(confirmed === true);
  }
}