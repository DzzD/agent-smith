import { AdminUser } from '../../db/models/AdminUser.js';
import { AdminApiServerComponent } from './AdminApiServerComponent.js';

export class AdminUsersServerComponent extends AdminApiServerComponent
{
  users = new AdminUser();

  async start()
  {
    this.route('get', '/users', async (request, response) => response.json(await this.users.list()), { admin: true });
    this.route('post', '/users', this.createUser.bind(this), { admin: true });
    this.route('patch', '/users/:uuid', this.setActive.bind(this), { admin: true });
    this.route('put', '/users/:uuid', this.updateUser.bind(this), { admin: true });
    this.route('delete', '/users/:uuid', this.deleteUser.bind(this), { admin: true });
  }

  async createUser(request, response)
  {
    const { login, password, isAdmin, displayName, active } = request.body ?? {};
    const user = await this.users.create(login, password, isAdmin === true, displayName, active);
    return user ? response.status(201).json(user) : response.status(409).json({ error: 'This username is already in use.' });
  }

  async updateUser(request, response, actor)
  {
    const { uuid } = request.params;
    if (!this.isUuid(uuid)) throw new TypeError('Invalid account ID.');
    try
    {
      const user = await this.users.updateAccount(actor.uuid, uuid, request.body ?? {});
      if (!user) return response.status(409).json({ error: 'Only user accounts can be edited here.' });
      return response.json(user);
    }
    catch (error)
    {
      const code = error.originalError?.code ?? error.code;
      if (code === '23505') return response.status(409).json({ error: 'This username is already in use.' });
      throw error;
    }
  }

  async setActive(request, response, user)
  {
    const { uuid } = request.params;
    const { active } = request.body ?? {};
    if (!this.isUuid(uuid) || typeof active !== 'boolean') throw new TypeError('Invalid account or status.');
    if (!await this.users.setActive(user.uuid, uuid, active))
    {
      return response.status(409).json({ error: 'Only user accounts can be enabled or disabled here.' });
    }
    return response.status(204).end();
  }

  async deleteUser(request, response, user)
  {
    const { uuid } = request.params;
    if (!this.isUuid(uuid)) throw new TypeError('Invalid account ID.');
    if (!await this.users.deleteAccount(user.uuid, uuid))
    {
      return response.status(409).json({ error: 'Only user accounts can be deleted here.' });
    }
    return response.status(204).end();
  }
}
