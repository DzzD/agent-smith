import { Log } from '../app/Log.js';
import { DbManager } from '../app/db/DbManager.js';
import { AdminServer } from './server/AdminServer.js';

const env = process.env;
const database = env.AGENT_PG_DB?.trim();
if (!database || !env.AGENT_PG_HOST?.trim() || !env.AGENT_PG_USER?.trim())
{
  throw new Error('Configure AGENT_PG_DB, AGENT_PG_HOST and AGENT_PG_USER in the root .env.');
}

DbManager.addDatabase({
  name: database,
  host: env.AGENT_PG_HOST,
  port: Number(env.AGENT_PG_PORT ?? 5433),
  user: env.AGENT_PG_USER,
  password: env.AGENT_PG_PASSWORD,
  database,
  poolSize: Number(env.AGENT_PG_POOL_SIZE ?? 20),
});

const server = new AdminServer({ basePath: env.AGENT_ADMIN_HTTP_BASE_PATH || '/' });
const host = env.AGENT_ADMIN_HTTP_HOST || '127.0.0.1';
await server.start(host, Number(env.AGENT_ADMIN_HTTP_PORT ?? 31750));
const urlHost = host.includes(':') ? `[${host}]` : host;
Log.info(`[AdminServer] Back-office disponible sur http://${urlHost}:${server.httpServer.address().port}${server.basePath}/`);
