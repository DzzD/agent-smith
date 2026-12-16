import express from 'express';
import { ServerComponent } from '../../../app/server/ServerComponent.js';
import { AdminSession } from '../../db/models/AdminSession.js';

export class AdminApiServerComponent extends ServerComponent
{
  sessions = new AdminSession();
  cookieName = 'smith_admin_session';

  sessionToken(request)
  {
    const cookie = (request.headers.cookie ?? '').split(';').map(part => part.trim());
    return cookie.find(part => part.startsWith(`${this.cookieName}=`))?.slice(this.cookieName.length + 1);
  }

  cookieOptions(request)
  {
    return { path: this.server.basePath || '/', httpOnly: true, sameSite: 'strict', secure: request.secure };
  }

  isUuid(value)
  {
    return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value ?? '');
  }

  route(method, path, handler, { auth = true, admin = false, limit = '128kb' } = {})
  {
    this.server.application[method](`${this.server.basePath}/api${path}`, express.json({ limit }), async (request, response) =>
    {
      response.set('Cache-Control', 'no-store');
      if (method !== 'get' && request.get('x-smith-admin') !== '1')
      {
        return response.status(403).json({ error: 'Request denied.' });
      }
      try
      {
        const user = auth ? await this.sessions.findUser(this.sessionToken(request)) : null;
        if (auth && !user) return response.status(401).json({ error: 'Sign in to continue.' });
        if (admin && !user.is_admin) return response.status(403).json({ error: 'Administrator access is required.' });
        return await handler(request, response, user);
      }
      catch (error)
      {
        if (error.agentStatus) return response.status(error.agentStatus).json({ error: error.message });
        if (error instanceof TypeError) return response.status(400).json({ error: error.message });
        console.error('[Agent Admin] API operation failed:', error.name);
        return response.status(500).json({ error: 'The request failed.' });
      }
    });
  }
}
