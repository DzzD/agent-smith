import path from 'node:path';
import { stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { StaticFileServerComponent } from '../../../app/server/components/StaticFileServerComponent.js';

export class AdminStaticServerComponent extends StaticFileServerComponent
{
  get staticDirectory()
  {
    return fileURLToPath(new URL('../../public/', import.meta.url));
  }

  get frameworkDirectory()
  {
    const require = createRequire(import.meta.url);
    return path.join(path.dirname(require.resolve('app-core/package.json')), 'src', 'public');
  }

  async start()
  {
    const { basePath } = this.server;
    if (basePath)
    {
      this.server.application.get(basePath, (request, response, next) =>
      {
        if (request.path !== basePath) return next();
        return response.redirect(302, `${basePath}/${request.originalUrl.slice(basePath.length)}`);
      });
    }
    this.server.application.use(basePath || '/', async (request, response, next) =>
    {
      if (!['GET', 'HEAD'].includes(request.method) || /^\/api(?:\/|$)/.test(request.path)) return next();
      try
      {
        const relative = decodeURIComponent(request.path).replace(/^\/+/, '') || 'index.html';
        if (relative.split('/').some(part => part.startsWith('.')) || /[\\:\0]/.test(relative)) return response.sendStatus(404);
        const filename = path.resolve(this.staticDirectory, relative);
        const result = await this.getStaticFile(filename, request);
        if (!result) return next();
        return response.type(path.extname(filename)).send(result.content);
      }
      catch (error)
      {
        if (error instanceof URIError) return response.sendStatus(400);
        return next(error);
      }
    });
  }

  async resolveStaticFile(filename)
  {
    const relative = path.relative(this.staticDirectory, filename);
    const segments = relative.split(path.sep);
    const prefixed = ['app', 'core'].includes(segments[0]);
    const roots = prefixed
      ? [this.staticDirectory, this.frameworkDirectory]
      : [this.staticDirectory, ...this.fallbackDirectories.map(layer => path.join(this.frameworkDirectory, layer))];
    for (const root of roots)
    {
      const candidate = path.join(root, relative);
      const entry = await stat(candidate).catch(() => null);
      if (entry?.isFile()) return candidate;
    }
    return null;
  }
}
