import { SelectComponent } from '../../app/js/SelectComponent.js';
import { AdminPopup } from '../base/AdminPopup.js';

export class ConfigEditorPopup extends AdminPopup
{
  async onLoad()
  {
    await super.onLoad();
    await SelectComponent.prepare();
    this.find('form').addEventListener('submit', event => this.save(event));
    this.find('[name="unset"]').addEventListener('change', () => this.updateUnset());
    this.find('[name="key"]').addEventListener('input', event => this.updateNewField(event.target.value));
  }

  edit(row, agent, trigger)
  {
    this.row = row;
    this.agent = agent;
    const form = this.find('form');
    form.reset();
    form.elements.key.value = row?.key ?? '';
    form.elements.key.readOnly = Boolean(row);
    form.elements.description.value = row?.description ?? '';
    form.elements.unset.checked = !agent && !row?.source;
    this.find('[data-unset]').hidden = Boolean(agent);
    this.find('[data-title]').textContent = row ? 'Edit setting' : 'Add setting';
    this.find('[data-message]').textContent = '';
    this.renderField(row?.type ?? 'json', Boolean(row?.secret), row?.value);
    this.showPopup(trigger);
  }

  updateNewField(key)
  {
    if (this.row) return;
    const secret = /(?:^|_)(?:PASSWORD|PASSWD|SECRET|TOKEN|KEY|BEARER)(?:_|$)/.test(key);
    if (secret !== this.secret) this.renderField(secret ? 'string' : 'json', secret, undefined);
  }

  renderField(type, secret, value)
  {
    this.type = type;
    this.secret = secret;
    const label = document.createElement('label');
    const select = type === 'boolean' && !secret;
    const fieldLabel = secret ? 'New secret value' : type === 'json' ? 'JSON value' : 'Value';
    label.textContent = fieldLabel;
    this.field = select ? SelectComponent.createField({ label: fieldLabel, options: SelectComponent.booleanOptions, value: String(value === true) }) :
      document.createElement(type === 'json' && !secret ? 'textarea' : 'input');
    if (secret)
    {
      this.field.type = 'password';
      this.field.autocomplete = 'new-password';
      this.field.placeholder = this.row?.source ? 'Leave blank to keep the value' : '';
    }
    else if (!select)
    {
      if (type === 'number')
      {
        this.field.type = 'number';
        this.field.min = '1';
        this.field.step = '1';
      }
      this.field.value = value == null ? '' : type === 'json' ? JSON.stringify(value) : String(value);
      if (type === 'json') this.field.placeholder = 'Examples: "text", 200, false';
    }
    label.append(this.field);
    this.find('[data-value]').replaceChildren(label);
    this.updateUnset();
  }

  updateUnset()
  {
    const unset = this.find('[name="unset"]').checked;
    this.field.disabled = unset;
    this.find('[data-value]').hidden = unset;
  }

  readValue()
  {
    const value = this.field.value;
    if (this.secret || this.type === 'string') return value;
    if (this.type === 'size' && value.endsWith('%')) return value;
    if (!value.trim()) throw new Error('Enter a value.');
    return JSON.parse(value);
  }

  async save(event)
  {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    const message = this.find('[data-message]');
    button.disabled = true;
    message.textContent = '';
    try
    {
      const body = { description: form.elements.description.value };
      if (!this.agent) body.unset = form.elements.unset.checked;
      const preserveSecret = this.secret && !this.field.value && !this.agent && this.row?.source === 'global';
      if (!body.unset && !preserveSecret) body.value = this.readValue();
      if (this.agent && this.secret && !body.value) throw new Error('Enter the new secret value.');
      await this.sharedData.saveConfig(this.agent, form.elements.key.value, body);
      this.close();
      this.node.dispatchEvent(new Event('saved-setting'));
    }
    catch (error)
    {
      message.textContent = error instanceof SyntaxError ? 'Invalid JSON value.' : error.message;
    }
    finally
    {
      button.disabled = false;
    }
  }
}
