import { SelectComponent } from '../../app/js/SelectComponent.js';
import { AdminPopup } from '../base/AdminPopup.js';

export class ConfigEditorPopup extends AdminPopup
{
  #opening = false;
  #saving = false;

  async onLoad()
  {
    await super.onLoad();
    await SelectComponent.prepare();
    this.find('form').addEventListener('submit', event => this.save(event));
    this.find('[name="unset"]').addEventListener('change', () => this.updateUnset());
    this.find('[name="key"]').addEventListener('input', event => this.updateNewField(event.target.value));
  }

  async edit(row, agent, trigger)
  {
    if (this.node.open || this.#opening || this.#saving) return;
    this.row = row;
    this.agent = agent;
    const form = this.find('form');
    const hasValue = agent ? row?.source === 'agent' : Boolean(row?.hasGlobalValue);
    form.reset();
    form.elements.key.value = row?.key ?? '';
    form.elements.key.readOnly = Boolean(row);
    form.elements.description.value = row?.description ?? '';
    form.elements.description.readOnly = Boolean(row && agent);
    form.elements.unset.checked = !agent && !hasValue;
    this.find('[data-unset]').hidden = Boolean(agent);
    this.find('[data-title]').textContent = row ? 'Edit setting' : 'Add setting';
    this.find('[data-message]').textContent = '';
    this.renderField(row?.type ?? 'json', Boolean(row?.secret), hasValue, agent ? row?.value : row?.globalValue);
    this.initial = { unset: form.elements.unset.checked, value: this.field.value, description: form.elements.description.value };
    this.groupKey = row?.group?.key ?? '';
    const groupContainer = this.find('[data-setting-group]');
    groupContainer.hidden = !row;
    const groupMount = this.find('[data-group-field]');
    this.groupField = null;
    groupMount.replaceChildren();
    if (!row) return this.showPopup(trigger);

    this.#opening = true;
    try
    {
      const groups = await this.sharedData.listConfigGroups();
      const options = [{ value: '', label: 'Other settings' }, ...groups.map(({ key, label }) => ({ value: key, label }))];
      this.groupField = SelectComponent.createField({ label: 'Group for all configurations', options, value: this.groupKey });
      groupMount.append(this.groupField);
    }
    catch (error)
    {
      groupContainer.hidden = true;
      this.find('[data-message]').textContent = error.message;
    }
    finally
    {
      this.#opening = false;
    }
    if (trigger && !trigger.isConnected) return;
    await this.showPopup(trigger);
  }

  updateNewField(key)
  {
    if (this.row) return;
    const secret = /(?:^|_)(?:PASSWORD|PASSWD|SECRET|TOKEN|KEY|BEARER)(?:_|$)/.test(key);
    if (secret !== this.secret) this.renderField(secret ? 'string' : 'json', secret, false);
  }

  renderField(type, secret, hasValue, value)
  {
    this.type = type;
    this.secret = secret;
    const label = document.createElement('label');
    const select = type === 'boolean' && !secret;
    const fieldLabel = secret ? 'New secret value' : type === 'json' ? 'JSON value' : this.agent ? 'Agent value' : 'Global value';
    label.textContent = fieldLabel;
    const placeholder = this.agent && !hasValue ? (this.row?.isGlobal && !this.row.isAgentApi ? 'Inherited' : 'Not set') : '';
    this.field = select ? SelectComponent.createField({
      label: fieldLabel, placeholder, options: SelectComponent.booleanOptions, value: placeholder ? '' : String(value === true),
    }) :
      document.createElement(type === 'json' && !secret ? 'textarea' : 'input');
    if (secret)
    {
      this.field.type = 'password';
      this.field.autocomplete = 'new-password';
      this.field.placeholder = hasValue ? 'Leave blank to keep the value' : placeholder;
    }
    else if (!select)
    {
      if (type === 'number')
      {
        this.field.type = 'number';
        this.field.min = this.row?.key === 'AGENT_API_PORT' ? '0' : '1';
        if (this.row?.key === 'AGENT_API_PORT') this.field.max = '65535';
        this.field.step = '1';
      }
      this.field.value = !hasValue ? '' : type === 'json' ? JSON.stringify(value) : String(value ?? '');
      if (type === 'json') this.field.placeholder = 'Examples: "text", 200, false';
      else this.field.placeholder = placeholder;
    }
    const container = this.find('[data-value]');
    if (select) container.replaceChildren(label, this.field);
    else
    {
      label.append(this.field);
      container.replaceChildren(label);
    }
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
    if (this.type === 'number' && value !== '') return this.field.valueAsNumber;
    if (this.type === 'size' && value.endsWith('%')) return value;
    if (!value.trim()) throw new Error('Enter a value.');
    return JSON.parse(value);
  }

  async save(event)
  {
    event.preventDefault();
    if (this.#saving) return;
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    const message = this.find('[data-message]');
    this.#saving = button.disabled = true;
    message.textContent = '';
    let savedValue = false;
    try
    {
      const key = form.elements.key.value;
      const current = { unset: form.elements.unset.checked, value: this.field.value, description: form.elements.description.value };
      const valueChanged = !this.row || current.unset !== this.initial.unset || (!current.unset && current.value !== this.initial.value);
      const descriptionChanged = !this.agent && current.description !== this.initial.description;
      const groupKey = this.groupField?.value ?? this.groupKey;
      if (valueChanged || descriptionChanged)
      {
        const body = { description: current.description };
        if (valueChanged && current.unset) body.unset = true;
        else if (valueChanged)
        {
          body.value = this.readValue();
          if (this.secret && !body.value) throw new Error('Enter the new secret value.');
        }
        await this.sharedData.saveConfig(this.agent, key, body);
        this.initial = current;
        savedValue = true;
      }
      if (groupKey !== this.groupKey) await this.sharedData.assignConfigGroup(key, groupKey || null);
      await super.close();
      if (savedValue || groupKey !== this.groupKey) this.node.dispatchEvent(new Event('saved-setting'));
    }
    catch (error)
    {
      if (savedValue) this.node.dispatchEvent(new Event('saved-setting'));
      const reason = error instanceof SyntaxError ? 'Invalid JSON value.' : error.message;
      message.textContent = savedValue ? `Setting saved. Group not changed: ${reason}` : reason;
    }
    finally
    {
      this.#saving = button.disabled = false;
    }
  }

  close()
  {
    if (!this.#saving) return super.close();
  }
}
