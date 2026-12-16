import { Component } from '../../app/js/Component.js';
import { SelectComponent } from '../../app/js/SelectComponent.js';

export class ConfigGridComponent extends Component
{
  static appcoreClass = 'components.config-grid.config-grid-component';
  static appcoreCss = 'components.config-grid.config-grid-component';
  groups = [];

  async onLoad()
  {
    await super.onLoad();
    await SelectComponent.prepare();
    this.find('[data-search]').addEventListener('input', () => this.filterRows());
    this.find('[data-overrides]').addEventListener('change', () => this.filterRows());
  }

  setRows(rows, agent, canEdit)
  {
    if (this.agent?.uuid !== agent?.uuid)
    {
      this.find('[data-search]').value = '';
      this.find('[data-overrides]').checked = false;
    }
    this.agent = agent;
    this.canEdit = canEdit;
    this.find('[data-overrides-label]').hidden = !agent;
    const groups = new Map();
    for (const setting of rows)
    {
      const key = setting.group?.key ?? null;
      if (!groups.has(key))
      {
        const section = this.find('[data-group-template]').content.firstElementChild.cloneNode(true);
        section.querySelector('h2').textContent = setting.group?.label ?? 'Other settings';
        const heading = section.querySelector('[data-override-heading]');
        heading.textContent = agent?.name || agent?.uid || '';
        heading.hidden = !agent;
        groups.set(key, { key, displayOrder: setting.group?.displayOrder ?? Infinity, section, body: section.querySelector('tbody'), rows: [] });
      }
      const row = {
        ...setting,
        hasGlobalValue: setting.hasGlobalValue ?? setting.source === 'global',
        globalValue: setting.globalValue ?? (setting.source === 'global' ? setting.value : null),
      };
      const group = groups.get(key);
      group.rows.push(row);
      group.body.append(this.createRow(row));
    }
    this.groups = Array.from(groups.values()).sort((left, right) =>
      Number(left.key === null) - Number(right.key === null) || left.displayOrder - right.displayOrder);
    this.find('[data-config-groups]').replaceChildren(...this.groups.map(group => group.section));
    this.filterRows();
  }

  filterRows()
  {
    const query = this.find('[data-search]').value.trim().toLowerCase();
    const overrides = this.agent && this.find('[data-overrides]').checked;
    let hasMatches = false;
    for (const { section, body, rows } of this.groups)
    {
      let groupHasMatches = false;
      for (const [index, row] of rows.entries())
      {
        const matches = (!overrides || row.source === 'agent') &&
          `${row.key} ${row.description}`.toLowerCase().includes(query);
        body.rows[index].hidden = !matches;
        if (matches) groupHasMatches = true;
      }
      section.hidden = !groupHasMatches;
      if (groupHasMatches) hasMatches = true;
    }
    this.find('[data-empty]').hidden = hasMatches;
  }

  formatValue(row, value)
  {
    if (row.secret) return '••••••••';
    if (typeof value === 'string' && value !== '') return value;
    return JSON.stringify(value);
  }

  createRow(row)
  {
    const node = this.find('[data-row-template]').content.firstElementChild.cloneNode(true);
    node.querySelector('[data-key]').textContent = row.key;
    node.querySelector('[data-description]').textContent = row.description;
    node.querySelector('[data-description]').hidden = !row.description;
    const global = node.querySelector('[data-global-cell]');
    const override = node.querySelector('[data-override-cell]');
    override.hidden = !this.agent;
    global.classList.toggle('is-effective-value', row.source === 'global');
    override.classList.toggle('is-effective-value', row.source === 'agent');

    global.querySelector('code').textContent = row.hasGlobalValue ? this.formatValue(row, row.globalValue) : '—';
    override.querySelector('code').textContent = row.source === 'agent' ? this.formatValue(row, row.value) : '—';
    if (this.canEdit) this.bindValueEditor(node, this.agent ? override : global, row, this.agent);
    return node;
  }

  createValueInput(row, agent, hasValue)
  {
    const placeholder = agent && !row.isAgentApi ? 'Inherited' : 'Not set';
    const label = `${agent ? 'Override' : 'Global value'} for ${row.key}`;
    const value = hasValue ? (agent ? row.value : row.globalValue) : null;
    if (row.type === 'boolean' && !row.secret)
    {
      return SelectComponent.createField({ label, placeholder, options: SelectComponent.booleanOptions, value: String(value ?? '') });
    }

    const field = document.createElement('input');
    field.name = row.key;
    field.setAttribute('aria-label', label);
    field.required = row.secret || row.type !== 'string';
    if (row.secret)
    {
      field.type = 'password';
      field.autocomplete = 'new-password';
      field.placeholder = hasValue ? this.formatValue(row, null) : placeholder;
      return field;
    }
    else
    {
      field.autocomplete = 'off';
      field.placeholder = placeholder;
      if (row.type === 'number')
      {
        field.type = 'number';
        field.min = row.key === 'AGENT_API_PORT' ? '0' : '1';
        if (row.key === 'AGENT_API_PORT') field.max = '65535';
        field.step = '1';
      }
    }
    if (hasValue)
    {
      field.value = row.type === 'json' ? JSON.stringify(value) : String(value ?? '');
    }
    else field.value = '';
    return field;
  }

  readValue(row, field)
  {
    if (row.secret || row.type === 'string') return field.value;
    if (row.type === 'number') return field.valueAsNumber;
    const value = field.value.trim();
    if (row.type === 'size' && value.endsWith('%')) return value;
    return JSON.parse(value);
  }

  bindValueEditor(node, cell, row, agent)
  {
    const hasValue = agent ? row.source === 'agent' : row.hasGlobalValue;
    const template = this.find('[data-value-editor]');
    cell.replaceChildren(template.content.cloneNode(true));
    const form = cell.querySelector('form');
    const field = this.createValueInput(row, agent, hasValue);
    const reset = form.querySelector('[data-reset]');
    const trigger = form.querySelector('[data-edit]');
    trigger.setAttribute('aria-label', `Edit setting ${row.key}`);
    trigger.addEventListener('click', () => this.node.dispatchEvent(new CustomEvent('edit-setting', { detail: { row, trigger } })));
    const message = cell.querySelector('[data-error]');
    const apiSetting = row.isAgentApi;
    const resetLabel = apiSetting ? 'Clear agent value' : agent ? 'Restore global value' : 'Clear global value';
    form.prepend(field);
    reset.hidden = !hasValue || (agent && row.isGlobal === false && !apiSetting);
    reset.title = resetLabel;
    reset.textContent = agent ? '↶' : '×';
    reset.setAttribute('aria-label', `${resetLabel} for ${row.key}`);
    const remove = this.bindRemoveSetting(node, cell, field, reset, row, agent, message);

    const save = async (clear) =>
    {
      if (field.disabled) return;
      const restoreFocus = form.contains(document.activeElement);
      field.disabled = reset.disabled = trigger.disabled = remove.disabled = true;
      message.textContent = '';
      try
      {
        const value = clear ? undefined : this.readValue(row, field);
        const displayedValue = row.secret ? null : value;
        if (!agent)
        {
          await this.sharedData.saveGlobalValue(row.key, value);
          row.hasGlobalValue = !clear;
          row.globalValue = clear ? null : displayedValue;
        }
        else if (clear)
        {
          await this.sharedData.resetConfig(agent, row.key);
        }
        else
        {
          await this.sharedData.saveConfig(agent, row.key, { value });
        }
        const overridden = Boolean(agent && !clear);
        row.source = overridden ? 'agent' : row.hasGlobalValue ? 'global' : null;
        row.value = overridden ? displayedValue : row.globalValue;
        if (!node.isConnected) return;
        const updated = this.createRow(row);
        node.replaceWith(updated);
        this.filterRows();
        if (restoreFocus && document.activeElement === document.body && !updated.hidden)
        {
          updated.querySelector('[data-value-form] > :is(input, [data-appcore-class~="app.js.select-component"])').focus();
        }
      }
      catch (error)
      {
        message.textContent = error instanceof SyntaxError ? 'Invalid JSON or numeric value.' : error.message;
      }
      finally
      {
        field.disabled = reset.disabled = trigger.disabled = remove.disabled = false;
      }
    };

    form.addEventListener('submit', event =>
    {
      event.preventDefault();
      save(false);
    });
    field.addEventListener('change', () => form.requestSubmit());
    reset.addEventListener('click', () => save(true));
  }

  bindRemoveSetting(node, cell, field, reset, row, agent, message)
  {
    const remove = cell.querySelector('[data-remove]');
    remove.hidden = Boolean(agent && (row.isGlobal !== false || row.isAgentApi));
    remove.title = agent ? 'Delete agent setting' : 'Delete global setting';
    remove.setAttribute('aria-label', `${remove.title} ${row.key}`);
    const prompt = agent
      ? 'Delete this setting for this agent?'
      : 'Delete from global configuration? Existing agent overrides will be kept.';
    remove.addEventListener('click', async () =>
    {
      if (field.disabled) return;
      const confirmed = await this.getChild('::confirmation').confirm(prompt, remove);
      if (!confirmed || field.disabled || !node.isConnected) return;
      field.disabled = reset.disabled = remove.disabled = true;
      message.textContent = '';
      try
      {
        if (agent) await this.sharedData.resetConfig(agent, row.key);
        else await this.sharedData.removeGlobalSetting(row.key);
        if (!node.isConnected) return;
        const group = this.groups.find(({ body }) => body.contains(node));
        group.rows.splice(group.rows.indexOf(row), 1);
        node.remove();
        this.filterRows();
        if (document.activeElement === document.body) this.find('[data-search]').focus();
      }
      catch (error)
      {
        message.textContent = error.message;
      }
      finally
      {
        field.disabled = reset.disabled = remove.disabled = false;
      }
    });
    return remove;
  }
}
