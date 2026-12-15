import { CoreSelectComponent } from '../../core/js/CoreSelectComponent.js';

export class SelectComponent extends CoreSelectComponent
{
  static #template;
  static #counter = 0;
  static #openSelect = null;
  static booleanOptions = [{ value: 'true', label: 'True' }, { value: 'false', label: 'False' }];

  #element;
  #listeners;

  static async prepare()
  {
    if (!this.#template)
    {
      const template = document.createElement('template');
      template.innerHTML = (await Loader.loadTemplate('core/tpl/select-component.tpl.html')).trim();
      this.#template = template.content.firstElementChild;
    }
    await Loader.loadStyle('app/css/select-component.css');
  }

  static createField({ label, placeholder = '', options, value = '' })
  {
    const component = new SelectComponent();
    const field = this.#template.cloneNode(true);
    field.removeAttribute('data-template');
    component.#element = field;
    component.placeholder = placeholder;
    component.options = options;
    component.value = value;

    const button = component.find('.select-button');
    const choices = component.find('.select-options');
    choices.id = `admin-select-options-${++this.#counter}`;
    choices.setAttribute('role', 'listbox');
    choices.setAttribute('aria-label', label);
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-controls', choices.id);
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => component.isOpen ? component.closeOptions() : component.openOptions());
    field.addEventListener('keydown', event => component.keydown(event));
    field.addEventListener('focusout', event =>
    {
      if (component.isOpen && event.relatedTarget && !field.contains(event.relatedTarget)) component.closeOptions();
    });

    Object.defineProperties(field, {
      value: { get: () => component.value, set: value => { component.value = value; } },
      disabled: { get: () => button.disabled, set: disabled => { button.disabled = disabled; } },
      focus: { value: () => button.focus() },
    });
    return field;
  }

  get node()
  {
    return this.#element ?? super.node;
  }

  render()
  {
    super.render();
    for (const option of this.findAll('.select-option'))
    {
      option.tabIndex = -1;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(option.dataset.value === this.value));
    }
  }

  openOptions()
  {
    SelectComponent.#openSelect?.closeOptions();
    SelectComponent.#openSelect = this;
    this.isOpen = true;
    this.node.classList.add('is-open');
    const button = this.find('.select-button');
    const choices = this.find('.select-options');
    const rect = button.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom;
    const above = below < choices.offsetHeight + 4 && rect.top > below;
    choices.style.left = `${rect.left}px`;
    choices.style.width = `${rect.width}px`;
    choices.style.top = above ? 'auto' : `${rect.bottom + 4}px`;
    choices.style.bottom = above ? `${window.innerHeight - rect.top + 4}px` : 'auto';
    choices.style.maxHeight = `${Math.max(0, Math.min(256, (above ? rect.top : below) - 8))}px`;
    button.setAttribute('aria-expanded', 'true');

    this.#listeners = new AbortController();
    const { signal } = this.#listeners;
    document.addEventListener('pointerdown', event =>
    {
      if (!this.node.contains(event.target)) this.closeOptions();
    }, { capture: true, signal });
    document.addEventListener('scroll', event =>
    {
      if (!choices.contains(event.target)) this.closeOptions();
    }, { capture: true, signal });
    window.addEventListener('resize', () => this.closeOptions(), { signal });
  }

  closeOptions()
  {
    this.#listeners?.abort();
    this.isOpen = false;
    this.node.classList.remove('is-open');
    this.find('.select-button').setAttribute('aria-expanded', 'false');
    if (SelectComponent.#openSelect === this) SelectComponent.#openSelect = null;
  }

  keydown(event)
  {
    if (event.key === 'Escape' && this.isOpen)
    {
      event.preventDefault();
      event.stopPropagation();
      this.closeOptions();
      this.node.focus();
    }
    else if (['ArrowDown', 'ArrowUp'].includes(event.key))
    {
      event.preventDefault();
      if (!this.isOpen) this.openOptions();
      const options = this.findAll('.select-option');
      const index = options.indexOf(document.activeElement);
      const next = index === -1 ? (event.key === 'ArrowDown' ? 0 : options.length - 1) :
        (index + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length;
      options[next]?.focus();
    }
    else if (this.isOpen && event.target.matches('.select-option') && ['Enter', ' '].includes(event.key))
    {
      event.preventDefault();
      event.target.click();
    }
  }

  onChange(value)
  {
    this.closeOptions();
    this.node.focus();
    super.onChange(value);
  }
}
