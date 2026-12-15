import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

class DatabaseMigration
{
    static #databaseDirectory = path.dirname(fileURLToPath(import.meta.url));
    static #migrationDirectory = path.join(DatabaseMigration.#databaseDirectory, 'init');
    static #migrationFilePattern = /^(\d+)-.+\.sql$/;
    static #metadataTableName = 'database_metadata';
    static #databaseVersionCode = 'version_db';
    static #metadataMigrationVersion = 10;
    static #migrationLockId = 193748521;

    static #splitSqlStatements(sql)
    {
        const statements = [];
        let statementStart = null;
        let quote = null;
        let dollarQuote = null;
        let inLineComment = false;
        let inBlockComment = false;

        for (let index = 0; index < sql.length; index++)
        {
            const character = sql[index];
            const nextCharacter = sql[index + 1];

            if (inLineComment)
            {
                if (character === '\n') inLineComment = false;
                continue;
            }

            if (inBlockComment)
            {
                if (character === '*' && nextCharacter === '/')
                {
                    inBlockComment = false;
                    index++;
                }
                continue;
            }

            if (dollarQuote)
            {
                if (sql.startsWith(dollarQuote, index))
                {
                    index += dollarQuote.length - 1;
                    dollarQuote = null;
                }
                continue;
            }

            if (quote)
            {
                if (character === quote)
                {
                    if (nextCharacter === quote)
                    {
                        index++;
                    }
                    else
                    {
                        quote = null;
                    }
                }
                continue;
            }

            if (character === '-' && nextCharacter === '-')
            {
                inLineComment = true;
                index++;
                continue;
            }

            if (character === '/' && nextCharacter === '*')
            {
                inBlockComment = true;
                index++;
                continue;
            }

            if (statementStart === null && !/\s/.test(character)) statementStart = index;

            if (character === '\'' || character === '"')
            {
                quote = character;
                continue;
            }

            if (character === '$')
            {
                const match = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(sql.slice(index));

                if (match)
                {
                    dollarQuote = match[0];
                    index += dollarQuote.length - 1;
                    continue;
                }
            }

            if (character === ';')
            {
                const statement = sql.slice(statementStart, index + 1).trim();
                if (statement) statements.push(statement);
                statementStart = null;
            }
        }

        if (quote || dollarQuote || inBlockComment)
        {
            throw new Error('Unterminated SQL quote or comment');
        }

        if (statementStart !== null) statements.push(sql.slice(statementStart).trim());

        return statements;
    }

    static #getDatabaseConfig()
    {
        const config =
        {
            host: String(process.env.AGENT_PG_HOST ?? '').trim(),
            port: Number(process.env.AGENT_PG_PORT ?? 5433),
            user: String(process.env.AGENT_PG_USER ?? '').trim(),
            password: String(process.env.AGENT_PG_PASSWORD ?? ''),
            database: String(process.env.AGENT_PG_DB ?? '').trim()
        };

        const missingVariables = [];

        if (!config.host) missingVariables.push('AGENT_PG_HOST');
        if (!config.user) missingVariables.push('AGENT_PG_USER');
        if (!config.database) missingVariables.push('AGENT_PG_DB');
        if (!Number.isInteger(config.port) || config.port <= 0) missingVariables.push('AGENT_PG_PORT');

        if (missingVariables.length > 0)
        {
            throw new Error(`Missing or invalid database configuration: ${missingVariables.join(', ')}`);
        }

        return config;
    }

    static async #getMigrations()
    {
        const fileNames = await readdir(DatabaseMigration.#migrationDirectory);
        const migrations = fileNames.flatMap((fileName) =>
        {
            const match = DatabaseMigration.#migrationFilePattern.exec(fileName);
            return match ? [{ version: Number(match[1]), fileName }] : [];
        }).sort((left, right) => left.version - right.version);

        for (let index = 0; index < migrations.length; index++)
        {
            const migration = migrations[index];
            const expectedVersion = index + 1;

            if (migration.version !== expectedVersion)
            {
                throw new Error(`Expected migration version ${expectedVersion}, found ${migration.fileName}`);
            }
        }

        return migrations;
    }

    static async #getCurrentVersion(client)
    {
        const tableResult = await client.query('SELECT to_regclass($1) AS table_name', [`public.${DatabaseMigration.#metadataTableName}`]);

        if (!tableResult.rows[0].table_name)
        {
            return DatabaseMigration.#getLegacyVersion(client);
        }

        const versionResult = await client.query(`SELECT value FROM ${DatabaseMigration.#metadataTableName} WHERE code = $1`, [DatabaseMigration.#databaseVersionCode]);

        if (versionResult.rowCount === 0)
        {
            throw new Error(`Missing ${DatabaseMigration.#databaseVersionCode} in ${DatabaseMigration.#metadataTableName}`);
        }

        const version = Number(versionResult.rows[0].value);

        if (!Number.isInteger(version) || version < 0)
        {
            throw new Error(`Invalid database version: ${versionResult.rows[0].value}`);
        }

        return version;
    }

    static async #getLegacyVersion(client)
    {
        const tableResult = await client.query(`
            SELECT table_name
            FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_name IN ('agent', 'file', 'memory', 'memory_file')
        `);
        const tables = new Set(tableResult.rows.map(({ table_name: tableName }) => tableName));

        if (!tables.has('agent')) return 0;

        const columnResult = await client.query(`
            SELECT table_name, column_name, is_nullable, ordinal_position
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name IN ('event', 'file', 'memory')
        `);
        const columns = new Map(columnResult.rows.map((column) => [`${column.table_name}.${column.column_name}`, column]));

        if (columns.has('event.embedding') && columns.has('event.embedding_model')) return 9;
        if (tables.has('memory_file')) return 8;
        if (tables.has('memory') && columns.get('memory.stream_uuid')?.is_nullable === 'YES') return 7;
        if (tables.has('memory')) return 6;

        const eventUuidPosition = columns.get('file.event_uuid')?.ordinal_position;
        const namePosition = columns.get('file.name')?.ordinal_position;

        if (eventUuidPosition && namePosition && eventUuidPosition < namePosition) return 5;
        if (columns.get('event.type')?.is_nullable === 'NO') return 4;
        if (columns.has('file.event_uuid') && columns.has('file.active')) return 3;
        if (columns.has('file.agent_uuid') && columns.get('file.stream_uuid')?.is_nullable === 'YES') return 2;
        if (tables.has('file')) return 1;

        throw new Error('Cannot determine the version of this legacy Agent Smith database safely');
    }

    static async updateDatabase()
    {
        const migrations = await DatabaseMigration.#getMigrations();
        const client = new pg.Client(DatabaseMigration.#getDatabaseConfig());

        await client.connect();

        try
        {
            await client.query('SELECT pg_advisory_lock($1)', [DatabaseMigration.#migrationLockId]);

            const currentVersion = await DatabaseMigration.#getCurrentVersion(client);
            const latestVersion = migrations.at(-1)?.version ?? 0;

            if (currentVersion > latestVersion)
            {
                throw new Error(`Database version ${currentVersion} is newer than available migration version ${latestVersion}`);
            }

            const pendingMigrations = migrations.filter((migration) => migration.version > currentVersion);

            for (const migration of pendingMigrations)
            {
                console.log(`Applying migration ${migration.fileName}`);
                const sql = await readFile(path.join(DatabaseMigration.#migrationDirectory, migration.fileName), 'utf8');
                let statements = DatabaseMigration.#splitSqlStatements(sql);

                if (/^BEGIN\s*;$/i.test(statements[0]) && /^COMMIT\s*;$/i.test(statements.at(-1)))
                {
                    statements = statements.slice(1, -1);
                }

                if (statements.some((statement) => /^(BEGIN|START|COMMIT|END|ROLLBACK|ABORT|PREPARE)\b/i.test(statement)))
                {
                    throw new Error(`Unexpected transaction control in migration ${migration.fileName}`);
                }

                await client.query('BEGIN');

                if (migration.fileName === '028-global-config-defaults.sql')
                {
                    const { AgentConfig } = await import('../src/AgentConfig.js');
                    const { parse } = await import('dotenv');
                    const importFile = process.env.AGENT_CONFIG_IMPORT_FILE;
                    const env = importFile ? { ...process.env, ...parse(await readFile(importFile)) } : process.env;
                    const settings = Object.fromEntries(AgentConfig.importSettings(env, { legacyKeys: true })
                        .filter(({ key, value }) => value !== undefined && !AgentConfig.isAgentOnly(key))
                        .map(({ key, value }) => [key, value]));
                    await client.query("SELECT set_config('agent_smith.global_config_import', $1, true)", [JSON.stringify(settings)]);
                }

                for (const statement of statements)
                {
                    await client.query(statement);
                }

                if (migration.version >= DatabaseMigration.#metadataMigrationVersion)
                {
                    await client.query(
                        `INSERT INTO ${DatabaseMigration.#metadataTableName} (code, value) VALUES ($1, $2) ON CONFLICT (code) DO UPDATE SET value = EXCLUDED.value`,
                        [DatabaseMigration.#databaseVersionCode, String(migration.version)]
                    );
                }

                await client.query('COMMIT');
            }

            console.log(`Database is up to date at version ${latestVersion}`);
        }
        finally
        {
            await client.end();
        }
    }
}

await DatabaseMigration.updateDatabase();
