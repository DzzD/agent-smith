import { AdminUser } from '../../db/models/AdminUser.js';
import { AdminSession } from '../../db/models/AdminSession.js';
import { AdminApiServerComponent } from './AdminApiServerComponent.js';

export class AdminAuthServerComponent extends AdminApiServerComponent
{
  users = new AdminUser();

  async start()
  {
    this.route('get', '/session', (request, response, user) => response.json(user));
    this.route('post', '/session', this.login.bind(this), { auth: false });
    this.route('delete', '/session', this.logout.bind(this), { auth: false });
    this.route('patch', '/profile', this.updateProfile.bind(this));
  }

  async updateProfile(request, response, user)
  {
    const updated = await this.users.updateProfile(user.uuid, request.body ?? {}, AdminSession.hashToken(this.sessionToken(request)));
    if (!updated) return response.status(409).json({ error: 'The profile has changed. Try again.' });
    return response.json(updated);
  }

  async login(request, response)
  {
    const { login, password } = request.body ?? {};
    const user = await this.users.authenticate(login, password);
    if (!user) return response.status(401).json({ error: 'Incorrect username or password.' });
    await this.sessions.revoke(this.sessionToken(request));
    const token = await this.sessions.create(user.uuid);
    response.cookie(this.cookieName, token, { ...this.cookieOptions(request), maxAge: this.sessions.maxAge });
    return response.json(user);
  }

  async logout(request, response)
  {
    await this.sessions.revoke(this.sessionToken(request));
    response.clearCookie(this.cookieName, this.cookieOptions(request));
    return response.status(204).end();
  }
}
