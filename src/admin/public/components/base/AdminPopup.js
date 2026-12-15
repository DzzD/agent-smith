import { Window } from '../../app/js/Window.js';

export class AdminPopup extends Window
{
  static appcoreClass = 'components.base.admin-popup';
  static appcoreCss = 'components.base.admin-popup';

  async loadTemplate()
  {
    await super.loadTemplate();
    this.template = await Loader.loadTemplate('core/tpl/window.tpl.html');
    await super.loadTemplate();
  }

  async onLoad()
  {
    this.find('.window-modal-overlay').remove();
    const footer = this.find(':scope > .window-footer');
    if (footer?.querySelector('.window-confirm')) footer.remove();
    this.node.dataset.type = 'info';
    await super.onLoad();
    this.find('.window-close').setAttribute('aria-label', 'Close');
    this.find('[data-cancel]')?.addEventListener('click', () => this.close());
    this.node.addEventListener('cancel', event =>
    {
      event.preventDefault();
      this.close();
    });
    this.node.addEventListener('click', event =>
    {
      if (event.target !== this.node) return;
      const { left, right, top, bottom } = this.node.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) this.close();
    });
  }

  async showPopup(trigger = document.activeElement)
  {
    if (this.node.open) return;
    this.trigger = trigger;
    this.node.showModal();
    await this.open({ duration: 0 });
  }

  cancel()
  {
    return this.close();
  }

  validate()
  {
    return this.close();
  }

  async close()
  {
    if (!this.node.open) return;
    await this.hide({ duration: 0 });
    if (!this.node.open) return;
    this.node.close();
    this.trigger?.focus();
  }
}
