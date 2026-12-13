import path from 'node:path';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export class PostgresTestDatabase
{
  static async create(t, { beforeUpdate } = {})
  {
    const baseConnectionString = process.env.AGENT_ORM_TEST_DATABASE_URL;

    if (!baseConnectionString)
    {
      t.skip('AGENT_ORM_TEST_DATABASE_URL is not set.');
      return null;
    }

    const baseUrl = new URL(baseConnectionString);
    const databaseName = `agent_smith_${randomUUID().replace(/-/g, '')}`;
    const databaseUrl = new URL(baseConnectionString);
    databaseUrl.pathname = `/${databaseName}`;
    const admin = new pg.Client({ connectionString: baseUrl.toString() });

    try
    {
      await admin.connect();
      await admin.query(`CREATE DATABASE "${databaseName}" TEMPLATE template0`);
    }
    catch (error)
    {
      await admin.end().catch(() => {});
      t.skip(`Unable to create isolated PostgreSQL database: ${error.message}`);
      return null;
    }

    t.after(async () =>
    {
      const cleanup = new pg.Client({ connectionString: baseUrl.toString() });
      try
      {
        await cleanup.connect();
        await cleanup.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()', [databaseName]);
        await cleanup.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
      }
      finally
      {
        await cleanup.end().catch(() => {});
      }
    });

    await admin.end();

    const database = {
      connectionString: databaseUrl.toString(),
      databaseName,
      async connect()
      {
        const client = new pg.Client({ connectionString: databaseUrl.toString() });
        await client.connect();
        return client;
      },
      async migrate()
      {
        const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
        await promisify(execFile)(process.execPath, ['database/updateDb.js'], {
          cwd: repoRoot,
          env: {
            ...process.env,
            AGENT_PG_HOST: databaseUrl.hostname,
            AGENT_PG_PORT: databaseUrl.port || '5432',
            AGENT_PG_USER: decodeURIComponent(databaseUrl.username),
            AGENT_PG_PASSWORD: decodeURIComponent(databaseUrl.password),
            AGENT_PG_DB: databaseName,
          },
        });
      },
    };
    await beforeUpdate?.(database);
    await database.migrate();

    return database;
  }
}
