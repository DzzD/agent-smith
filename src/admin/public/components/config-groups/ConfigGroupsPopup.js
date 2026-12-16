import { AdminPopup } from '../base/AdminPopup.js';

export class ConfigGroupsPopup extends AdminPopup
{
  static appcoreClass = 'components.config-groups.config-groups-popup';
  static appcoreCss = 'components.config-groups.config-groups-popup';
  #busy = false;
  #groups = [];
  #selected = null;

  async onLoad()
  {
    await super.onLoad();
    this.find('[data-new-group]').addEventListener('click', () => this.showDetail(null));
    this.find('[data-group-form]').addEventListener('submit', event => this.save(event));
    this.find('[data-remove-group]').addEventListener('click', () => this.confirmDelete(true));
    this.find('[data-cancel-delete]').addEventListener('click', () => this.confirmDelete(false));
    this.find('[data-confirm-delete]').addEventListener('click', () => this.remove());
  }

  async openGroups(trigger)
  {
    if (this.node.open || this.#busy) return;
    this.#groups = [];
    this.showDetail(null, { hidden: true });
    this.find('[data-no-groups]').hidden = true;
    this.find('[data-group-scroll]').scrollTop = 0;
    await this.#run(async () =>
    {
      await this.showPopup(trigger);
      this.#groups = await this.sharedData.listConfigGroups();
      this.renderGroups();
    });
    this.find('[data-new-group]').focus();
  }

  renderGroups()
  {
    const list = this.find('[data-group-list]');
    list.replaceChildren(...this.#groups.map((group, index) =>
    {
      const row = document.createElement('div');
      row.className = 'admin-list-row config-group-row';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'config-group-option';
      button.title = group.label;
      const label = document.createElement('span');
      label.textContent = group.label;
      button.append(label);
      button.setAttribute('aria-pressed', String(group.key === this.#selected?.key));
      button.addEventListener('click', () => this.showDetail(group));
      row.append(button, this.orderButton(group, 'up', index === 0), this.orderButton(group, 'down', index === this.#groups.length - 1));
      return row;
    }));
    const count = this.#groups.length;
    this.find('[data-no-groups]').hidden = count > 0;
    this.find('[data-group-count]').textContent = `${count} ${count === 1 ? 'group' : 'groups'}`;
  }

  orderButton(group, direction, boundary)
  {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'config-group-order';
    button.dataset.direction = direction;
    button.title = direction === 'up' ? 'Move up' : 'Move down';
    button.setAttribute('aria-label', `${button.title} ${group.label}`);
    button.disabled = boundary;
    const icon = document.createElement('img');
    icon.src = `core/assets/icons/feather/arrow-${direction}.svg`;
    icon.alt = '';
    button.append(icon);
    button.addEventListener('click', async () =>
    {
      await this.#run(async () =>
      {
        this.#groups = await this.sharedData.moveConfigGroup(group.key, direction);
        if (this.#selected)
        {
          const selected = this.#groups.find(item => item.key === this.#selected.key);
          if (selected) this.#selected = selected;
          else this.showDetail(null, { hidden: true });
        }
        this.renderGroups();
        this.node.dispatchEvent(new Event('saved-group'));
      });
      const index = this.#groups.findIndex(item => item.key === group.key);
      const row = this.find('[data-group-list]').children[index];
      const next = row?.querySelector(`[data-direction="${direction}"]:enabled`) ?? row?.querySelector('.config-group-order:enabled');
      next?.focus();
    });
    return button;
  }

  showDetail(group, { hidden = false, focus = !hidden } = {})
  {
    this.#selected = group;
    const form = this.find('[data-group-form]');
    form.reset();
    form.elements.label.value = group?.label ?? '';
    this.find('[data-group-detail]').hidden = hidden;
    this.find('[data-delete-confirmation]').hidden = true;
    this.find('[data-group-message]').textContent = '';
    this.find('[data-group-title]').textContent = group ? 'Edit group' : 'New group';
    this.find('[data-save-group]').textContent = group ? 'Save' : 'Create group';
    this.find('[data-remove-group]').hidden = !group;
    this.renderGroups();
    if (focus) form.elements.label.focus();
  }

  async save(event)
  {
    event.preventDefault();
    const form = event.currentTarget;
    const label = form.elements.label.value.trim();
    if (!label)
    {
      this.find('[data-group-message]').textContent = 'Enter a group name.';
      form.elements.label.focus();
      return;
    }
    if (label === this.#selected?.label) return;
    await this.#run(async () =>
    {
      let group = this.#selected;
      if (group)
      {
        await this.sharedData.renameConfigGroup(group.key, label);
        group.label = label;
      }
      else
      {
        group = await this.sharedData.createConfigGroup(label);
        this.#groups.push(group);
      }
      this.showDetail(group, { focus: false });
      this.find('[data-group-list] [aria-pressed="true"]').scrollIntoView({ block: 'nearest' });
      this.node.dispatchEvent(new Event('saved-group'));
    });
    form.elements.label.focus();
  }

  confirmDelete(show)
  {
    this.find('[data-delete-name]').textContent = this.#selected?.label ?? '';
    this.find('[data-delete-confirmation]').hidden = !show;
    this.find(show ? '[data-cancel-delete]' : '[data-remove-group]').focus();
  }

  async remove()
  {
    const group = this.#selected;
    if (!group) return;
    await this.#run(async () =>
    {
      await this.sharedData.removeConfigGroup(group.key);
      this.#groups = this.#groups.filter(item => item.key !== group.key);
      this.showDetail(null, { hidden: true });
      this.node.dispatchEvent(new Event('saved-group'));
    });
    this.find('[data-new-group]').focus();
  }

  close()
  {
    if (!this.#busy) return super.close();
  }

  async #run(operation)
  {
    if (this.#busy) return;
    const message = this.find('[data-group-message]');
    const fields = this.find('[data-group-fields]');
    this.#busy = fields.disabled = true;
    message.textContent = '';
    try
    {
      await operation();
    }
    catch (error)
    {
      message.textContent = error.message;
    }
    finally
    {
      this.#busy = fields.disabled = false;
    }
  }
}