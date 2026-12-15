import { Screen } from '../../app/js/Screen.js';

export class AdminScreen extends Screen
{
  #controller;

  async loadContent(read, render)
  {
    this.deactivate();
    const controller = new AbortController();
    this.#controller = controller;
    const message = this.find('[data-message]');
    message.textContent = '';
    try
    {
      const result = await read(controller.signal);
      if (controller.signal.aborted) return;
      render(result);
      message.textContent = '';
    }
    catch (error)
    {
      if (!controller.signal.aborted) message.textContent = error.message;
    }
  }

  deactivate()
  {
    this.#controller?.abort();
  }

  onUnload()
  {
    this.deactivate();
    super.onUnload();
  }
}
