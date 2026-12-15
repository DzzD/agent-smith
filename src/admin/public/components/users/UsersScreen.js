import { SelectComponent } from '../../app/js/SelectComponent.js';
import { AdminScreen } from '../base/AdminScreen.js';

export class UsersScreen extends AdminScreen
{
  static appcoreClass = 'components.users.users-screen';
  static appcoreCss = 'components.users.users-screen';
  #users = [];
  #selected = null;

  async onLoad()
  {
    await super.onLoad();
    await SelectComponent.prepare();
    const roles = [{ value: 'false', label: 'User' }, { value: 'true', label: 'Administrator' }];
    const statuses = [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Disabled' }];
    const all = { value: '', label: 'All' };
    this.find('[data-filter-role]').append(SelectComponent.createField({ label: 'Filter by role', placeholder: 'All', options: [all, ...roles] }));
    this.find('[data-filter-status]').append(SelectComponent.createField({ label: 'Filter by status', placeholder: 'All', options: [all, ...statuses] }));
    this.find('[data-account-role]').append(SelectComponent.createField({ label: 'Role', options: roles }));
    this.find('[data-account-status]').append(SelectComponent.createField({ label: 'Status', options: statuses }));
    this.find('[data-filters]').addEventListener('input', () => this.render());
    this.find('[data-filters]').addEventListener('change', () => this.render());
    this.find('[data-filters]').addEventListener('submit', event => event.preventDefault());
    this.find('[data-add]').addEventListener('click', () => this.showDetail(null));
    this.find('[data-account-form]').addEventListener('submit', event => this.save(event));
    this.find('[data-delete-account]').addEventListener('click', () => this.confirmDelete(true));
    this.find('[data-cancel-delete]').addEventListener('click', () => this.confirmDelete(false));
    this.find('[data-confirm-delete]').addEventListener('click', () => this.deleteAccount());
  }

  reset()
  {
    this.find('[data-filters]').reset();
    this.find('[data-filter-role] > div').value = '';
    this.find('[data-filter-status] > div').value = '';
    this.hideDetail();
  }

  prepare()
  {
    this.#users = [];
    this.reset();
    this.find('[data-empty]').hidden = true;
    return this.loadContent(signal => this.sharedData.listUsers(signal), users =>
    {
      this.#users = users;
      this.render();
    });
  }

  render()
  {
    const fields = this.find('[data-filters]').elements;
    const name = fields.displayName.value.trim().toLowerCase();
    const login = fields.login.value.trim().toLowerCase();
    const role = this.find('[data-filter-role] > div').value;
    const status = this.find('[data-filter-status] > div').value;
    const users = this.#users.filter(user => (user.displayName || user.login).toLowerCase().includes(name) &&
      user.login.toLowerCase().includes(login) && (!role || String(user.is_admin) === role) &&
      (!status || String(user.active) === status));
    this.find('[data-users]').replaceChildren(...users.map(user => this.createRow(user)));
    this.find('[data-empty]').hidden = users.length > 0;
    this.find('[data-results-count]').textContent = `${users.length} ${users.length === 1 ? 'result' : 'results'}`;
  }

  createRow(user)
  {
    const row = this.find('[data-user-row]').content.firstElementChild.cloneNode(true);
    const name = user.displayName || user.login;
    row.querySelector('[data-initials]').textContent = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
    row.querySelector('[data-name]').textContent = name;
    row.querySelector('[data-login]').textContent = user.login;
    row.querySelector('[data-role]').textContent = user.is_admin ? 'Administrator' : 'User';
    const status = row.querySelector('[data-status]');
    status.textContent = user.active ? 'Active' : 'Disabled';
    status.classList.toggle('is-active', user.active);
    row.setAttribute('aria-pressed', String(this.#selected?.uuid === user.uuid));
    row.addEventListener('click', () =>
    {
      if (this.#selected?.uuid === user.uuid) this.hideDetail();
      else this.showDetail(user);
    });
    return row;
  }

  showDetail(user, { focus = true } = {})
  {
    this.#selected = user;
    const form = this.find('[data-account-form]');
    const fields = form.elements;
    const locked = Boolean(user?.is_admin);
    form.reset();
    fields.login.value = user?.login ?? '';
    fields.displayName.value = user?.displayName || user?.login || '';
    this.find('[data-account-role] > div').value = String(user?.is_admin ?? false);
    this.find('[data-account-status] > div').value = String(user?.active ?? true);
    fields.password.required = !user;
    this.find('[data-account-fields]').disabled = locked;
    this.find('[data-save-account]').hidden = locked;
    this.find('[data-delete-account]').hidden = !user || locked;
    this.find('[data-password-field]').hidden = locked;
    this.find('[data-account-title]').textContent = user ? 'Account details' : 'New account';
    this.find('[data-account-error]').textContent = '';
    this.find('[data-delete-confirmation]').hidden = true;
    this.find('[data-account-detail]').hidden = false;
    this.node.classList.add('has-account-detail');
    this.render();
    if (focus) (locked ? this.find('[data-users] [aria-pressed="true"]') : fields.login)?.focus();
  }

  hideDetail()
  {
    this.#selected = null;
    this.find('[data-account-form]').reset();
    this.find('[data-account-detail]').hidden = true;
    this.node.classList.remove('has-account-detail');
    this.render();
  }

  async save(event)
  {
    event.preventDefault();
    const selected = this.#selected;
    const fields = event.currentTarget.elements;
    const button = this.find('[data-save-account]');
    const remove = this.find('[data-delete-account]');
    const message = this.find('[data-account-error]');
    const body = {
      login: fields.login.value,
      displayName: fields.displayName.value,
      password: fields.password.value,
      isAdmin: this.find('[data-account-role] > div').value === 'true',
      active: this.find('[data-account-status] > div').value === 'true',
    };
    button.disabled = true;
    remove.disabled = true;
    message.textContent = '';
    try
    {
      const saved = selected ? await this.sharedData.updateUser(selected.uuid, body) : await this.sharedData.createUser(body);
      this.#users = [...this.#users.filter(user => user.uuid !== saved.uuid), saved].sort((a, b) => a.login.localeCompare(b.login));
      if (!this.find('[data-account-detail]').hidden && selected === this.#selected && this.node.closest('dialog')?.open)
      {
        this.showDetail(saved, { focus: false });
      }
      else this.render();
    }
    catch (error)
    {
      message.textContent = error.message;
    }
    finally
    {
      button.disabled = false;
      remove.disabled = false;
    }
  }

  confirmDelete(show)
  {
    this.find('[data-delete-confirmation]').hidden = !show;
    this.find('[data-delete-name]').textContent = this.#selected?.login ?? '';
    (show ? this.find('[data-cancel-delete]') : this.find('[data-delete-account]')).focus();
  }

  async deleteAccount()
  {
    const user = this.#selected;
    if (!user || user.is_admin) return;
    const confirm = this.find('[data-confirm-delete]');
    const save = this.find('[data-save-account]');
    const errorMessage = this.find('[data-account-error]');
    confirm.disabled = save.disabled = true;
    errorMessage.textContent = '';
    try
    {
      await this.sharedData.deleteUser(user.uuid);
      this.#users = this.#users.filter(account => account.uuid !== user.uuid);
      if (this.#selected === user) this.hideDetail();
      else this.render();
    }
    catch (error)
    {
      if (this.#selected === user) errorMessage.textContent = error.message;
    }
    finally
    {
      confirm.disabled = save.disabled = false;
    }
  }
}
