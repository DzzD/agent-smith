import { Component } from '../../app/js/Component.js';

export class NavigationComponent extends Component
{
  static appcoreClass = 'components.navigation.navigation-component';
  static appcoreCss = 'components.navigation.navigation-component';

  async onLoad()
  {
    await super.onLoad();
    this.enableDragScroll();
    const connect = this.find('[data-connect]');
    connect.addEventListener('click', () => this.node.dispatchEvent(new CustomEvent('connect-agent', { bubbles: true, detail: connect })));
    this.subscribe('session', () => { connect.hidden = !this.sharedData.user?.is_admin; });
    this.subscribe('navigation', () =>
    {
      this.find('[data-global]').setAttribute('aria-current', this.sharedData.screen === 'configuration' && !this.sharedData.agent ? 'page' : 'false');
    });
  }

  enableDragScroll()
  {
    const content = this.find('.navigation-content');
    let drag;
    let suppressClick = false;

    content.addEventListener('pointerdown', event =>
    {
      suppressClick = false;
      if (event.pointerType !== 'mouse' || event.button !== 0 || content.scrollHeight <= content.clientHeight) return;
      drag = { pointerId: event.pointerId, startY: event.clientY, scrollTop: content.scrollTop, active: false };
    });
    content.addEventListener('pointermove', event =>
    {
      if (!drag || drag.pointerId !== event.pointerId) return;
      const distance = event.clientY - drag.startY;
      if (!drag.active)
      {
        if (Math.abs(distance) < 5) return;
        content.setPointerCapture(event.pointerId);
        content.classList.add('is-dragging');
        drag.active = true;
        suppressClick = true;
      }
      content.scrollTop = drag.scrollTop - distance;
    });

    const finishDrag = event =>
    {
      if (!drag || drag.pointerId !== event.pointerId) return;
      drag = undefined;
      content.classList.remove('is-dragging');
    };
    content.addEventListener('pointerup', finishDrag);
    content.addEventListener('pointercancel', finishDrag);
    content.addEventListener('lostpointercapture', finishDrag);
    content.addEventListener('pointerleave', event =>
    {
      if (!drag?.active) finishDrag(event);
    });
    content.addEventListener('dragstart', event =>
    {
      if (drag) event.preventDefault();
    });
    content.addEventListener('click', event =>
    {
      if (!suppressClick || event.detail === 0) return;
      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    }, { capture: true });
  }
}
