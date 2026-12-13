import assert from 'node:assert/strict';
import test from 'node:test';
import { PostgresTestDatabase } from './PostgresTestDatabase.js';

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