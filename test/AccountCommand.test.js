import assert from 'node:assert/strict';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { promisify } from 'node:util';
import { DbManager } from '../src/app/db/DbManager.js';
import { AgentAccount } from '../src/app/db/models/AgentAccount.js';
import { PostgresTestDatabase } from './PostgresTestDatabase.js';

test('account CLI manages agent accounts and permissions in an isolated PostgreSQL database', async (t) =>
{
  const database = await PostgresTestDatabase.create(t);
  if (!database) return;

  DbManager.addDatabase({ name: database.databaseName, connectionString: database.connectionString });
  process.env.AGENT_PG_DB = database.databaseName;
  const fixture = await database.connect();
  const { rows: [agent] } = await fixture.query(`INSERT INTO agent (uid, name) VALUES ('smith', 'Smith') RETURNING uuid`);
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const cliPath = path.resolve(repoRoot, 'cli', 'agent-smith.js');
  const databaseUrl = new URL(database.connectionString);

  try
  {
    const runCli = async (...args) =>
    {
      return await promisify(execFile)(process.execPath, [cliPath, ...args], {
        cwd: repoRoot,
        env: {
          ...process.env,
          AGENT_PG_HOST: databaseUrl.hostname,
          AGENT_PG_PORT: databaseUrl.port || '5432',
          AGENT_PG_USER: decodeURIComponent(databaseUrl.username),
          AGENT_PG_PASSWORD: decodeURIComponent(databaseUrl.password),
          AGENT_PG_DB: database.databaseName,
        },
        encoding: 'utf8',
        windowsHide: true,
      });
    };

    const added = await runCli('account', 'add', '--agent', 'smith', '--login', 'owner', '--fullname', 'Owner');
    const token = added.stdout.trim();
    assert.match(token, /^[a-f0-9]{64}$/);
    assert.deepEqual((await AgentAccount.list('smith'))[0].permissions, []);

    await runCli('account', 'grant', '--agent', 'smith', '--login', 'owner', '--permission', 'browser-extension:use');
    await runCli('account', 'grant', '--agent', 'smith', '--login', 'owner', '--permission', 'statistics:read');
    let account = await AgentAccount.authenticate('smith', 'owner', AgentAccount.hashToken(token));
    assert.deepEqual(account.permissions, ['browser-extension:use', 'statistics:read']);

    const listed = await runCli('account', 'list', '--agent', 'smith');
    assert.match(listed.stdout, /owner/);
    assert.match(listed.stdout, /browser-extension:use/);
    assert.match(listed.stdout, /statistics:read/);

    await runCli('account', 'set-name', '--agent', 'smith', '--login', 'owner', '--fullname', 'Owner Prime');
    assert.equal((await AgentAccount.list('smith'))[0].fullName, 'Owner Prime');

    const rotated = await runCli('account', 'rotate-token', '--agent', 'smith', '--login', 'owner');
    const rotatedToken = rotated.stdout.trim();
    assert.match(rotatedToken, /^[a-f0-9]{64}$/);
    assert.equal(await AgentAccount.authenticate('smith', 'owner', AgentAccount.hashToken(token)), null);
    account = await AgentAccount.authenticate('smith', 'owner', AgentAccount.hashToken(rotatedToken));
    assert.ok(account);

    await runCli('account', 'revoke', '--agent', 'smith', '--login', 'owner', '--permission', 'statistics:read');
    assert.deepEqual((await AgentAccount.list('smith'))[0].permissions, ['browser-extension:use']);

    await runCli('account', 'revoke-token', '--agent', 'smith', '--login', 'owner');
    assert.equal(await AgentAccount.authenticate('smith', 'owner', AgentAccount.hashToken(rotatedToken)), null);
  }
  finally
  {
    await fixture.query('DELETE FROM agent_account_permission WHERE agent_account_uuid IN (SELECT uuid FROM agent_account WHERE agent_uuid = $1)', [agent.uuid]);
    await fixture.query('DELETE FROM agent_account WHERE agent_uuid = $1', [agent.uuid]);
    await fixture.query('DELETE FROM agent WHERE uuid = $1', [agent.uuid]);
    await fixture.end();
    await DbManager.removeDatabase(database.databaseName);
    delete process.env.AGENT_PG_DB;
  }
});

test('schema 18 upgrade preserves existing account credentials, revocation and chat ownership', async (t) =>
{
  const tokenHash = AgentAccount.hashToken('1'.repeat(64));
  let ownerUuid;
  const database = await PostgresTestDatabase.create(t, {
    async beforeUpdate(database)
    {
      const fixture = await database.connect();
      try
      {
        const migrations = new URL('../database/init/', import.meta.url);
        const names = (await readdir(migrations)).filter((name) => /^0(?:0[1-9]|1[0-8])-.+\.sql$/.test(name)).sort();
        for (const name of names) await fixture.query((await readFile(new URL(name, migrations), 'utf8')).trimStart());

        const { rows: [agent] } = await fixture.query("INSERT INTO agent (uid) VALUES ('smith') RETURNING uuid");
        await fixture.query("INSERT INTO agent (uid) VALUES ('other-smith')");
        const { rows: [owner] } = await fixture.query(`INSERT INTO browser_extension_user (agent_uuid, login, token_hash, full_name, browser)
          VALUES ($1, 'owner', $2, 'Owner', 'firefox') RETURNING uuid`, [agent.uuid, tokenHash]);
        ownerUuid = owner.uuid;
        await fixture.query(`INSERT INTO browser_extension_user (agent_uuid, login, token_hash, full_name, revoked_at)
          VALUES ($1, 'revoked', $2, 'Revoked', '2026-01-01T00:00:00Z')`, [agent.uuid, tokenHash]);
        await fixture.query(`WITH chat AS (
          INSERT INTO stream (agent_uuid, channel_uuid, stream_id)
          SELECT $1, uuid, 'old-chat' FROM channel WHERE uid = 'browser_extension' RETURNING uuid
        ) INSERT INTO stream_browser_extension_user (agent_uuid, stream_uuid, browser_extension_user_uuid)
          SELECT $1, uuid, $2 FROM chat`, [agent.uuid, ownerUuid]);
      }
      finally
      {
        await fixture.end();
      }
    },
  });
  if (!database) return;

  const fixture = await database.connect();
  DbManager.addDatabase({ name: database.databaseName, connectionString: database.connectionString });
  process.env.AGENT_PG_DB = database.databaseName;
  try
  {
    const { rows: [version] } = await fixture.query("SELECT value FROM database_metadata WHERE code = 'version_db'");
    assert.ok(Number(version.value) >= 19, 'The schema must include migration 19.');
    const owner = await AgentAccount.authenticate('smith', 'owner', tokenHash);
    assert.equal(owner?.uuid, ownerUuid);
    assert.deepEqual(owner.permissions, ['browser-extension:use']);
    assert.equal(await AgentAccount.authenticate('other-smith', 'owner', tokenHash), null);
    assert.equal(await AgentAccount.authenticate('smith', 'revoked', tokenHash), null);
    const revoked = (await AgentAccount.list('smith')).find(({ login }) => login === 'revoked');
    assert.equal(revoked.revokedAt.toISOString(), '2026-01-01T00:00:00.000Z');
    const { rows: [chat] } = await fixture.query(`SELECT o.agent_account_uuid FROM stream_browser_extension_user o
      JOIN stream s ON s.uuid = o.stream_uuid WHERE s.stream_id = 'old-chat'`);
    assert.equal(chat?.agent_account_uuid, ownerUuid);
  }
  finally
  {
    await fixture.end();
    await DbManager.removeDatabase(database.databaseName);
    delete process.env.AGENT_PG_DB;
  }
});
