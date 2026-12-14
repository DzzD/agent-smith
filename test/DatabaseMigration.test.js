import assert from 'node:assert/strict';
import test from 'node:test';
import { PostgresTestDatabase } from './PostgresTestDatabase.js';

test('migration 024 replaces file indexes even when the legacy index is absent', async (t) =>
{
  const database = await PostgresTestDatabase.create(t);
  if (!database) return;

  const client = await database.connect();
  try
  {
    await client.query(`
      ALTER TABLE public.memory DROP COLUMN consolidated_from;
      DROP TRIGGER file_check_scope_conflict ON public.file;
      DROP FUNCTION check_file_scope_conflict();
      DROP INDEX public.file_agent_name_idx;
      ALTER TABLE public.file DROP COLUMN scope;
      UPDATE database_metadata SET value = '23' WHERE code = 'version_db';
    `);

    await database.migrate();

    const { rows } = await client.query(`
      SELECT value AS version,
        to_regclass('public.file_global_name_uidx') IS NULL AS legacy_index_absent,
        (SELECT count(*)::int FROM pg_index
          WHERE indisunique AND indexrelid IN (
            to_regclass('public.file_legacy_unscoped_path_uidx'), to_regclass('public.file_agent_global_path_uidx')
          )) AS replacement_indexes
      FROM database_metadata WHERE code = 'version_db'
    `);
    assert.deepEqual(rows, [{ version: '25', legacy_index_absent: true, replacement_indexes: 2 }]);
  }
  finally
  {
    await client.end();
  }
});

test('migration rolls back schema changes when recording its version fails, then succeeds on retry', async (t) =>
{
  const database = await PostgresTestDatabase.create(t);
  if (!database) return;

  const client = await database.connect();
  try
  {
    await client.query(`
      ALTER TABLE public.memory DROP COLUMN consolidated_from;
      UPDATE database_metadata SET value = '24' WHERE code = 'version_db';
      CREATE FUNCTION reject_version_25() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.code = 'version_db' AND NEW.value = '25' THEN
          RAISE EXCEPTION 'version write rejected';
        END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER reject_version_25 BEFORE INSERT OR UPDATE ON database_metadata
        FOR EACH ROW EXECUTE FUNCTION reject_version_25();
    `);

    const readSchema = async () =>
    {
      const { rows } = await client.query(`
        SELECT value AS version,
          EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'memory' AND column_name = 'consolidated_from') AS has_column,
          to_regclass('public.memory_consolidated_from_idx') IS NOT NULL AS has_index
        FROM database_metadata WHERE code = 'version_db'
      `);
      return rows[0];
    };

    await assert.rejects(database.migrate(), (error) =>
    {
      assert.match(error.stderr, /version write rejected/);
      assert.doesNotMatch(error.stderr, /25P02/);
      return true;
    });
    assert.deepEqual(await readSchema(), { version: '24', has_column: false, has_index: false });

    await client.query('DROP TRIGGER reject_version_25 ON database_metadata');
    await database.migrate();
    assert.deepEqual(await readSchema(), { version: '25', has_column: true, has_index: true });
  }
  finally
  {
    await client.end();
  }
});