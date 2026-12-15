#!/usr/bin/env node
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { DbManager } from '../src/app/db/DbManager.js';
import { AgentListCommand } from './commands/agent/AgentListCommand.js';
import { AgentShowCommand } from './commands/agent/AgentShowCommand.js';
import { AgentAddCommand } from './commands/agent/AgentAddCommand.js';
import { AgentUpdateCommand } from './commands/agent/AgentUpdateCommand.js';
import { AgentImportConfigCommand } from './commands/agent/AgentImportConfigCommand.js';
import { AdminAddUserCommand } from './commands/admin/AdminAddUserCommand.js';
import { AccountCommand } from './commands/agent/AccountCommand.js';
import { MemoryReembedCommand } from './commands/memory/MemoryReembedCommand.js';
import { EventReembedCommand } from './commands/event/EventReembedCommand.js';

class AgentSmithCli
{
  static #printUsage()
  {
    console.log('Usage: agent-smith agent <list|show|add|update|import-config> [options]');
    console.log('  agent-smith agent list');
    console.log('  agent-smith agent show --uid smith');
    console.log('  agent-smith agent add --uid smith --name "Agent Smith"');
    console.log('  agent-smith agent update --uid smith --name "New name"');
    console.log('  agent-smith agent import-config --uid smith [--file <.env>]');
    console.log('  agent-smith admin add-user --login <login> (password from stdin)');
    console.log('  agent-smith account <add|list|set-name|grant|revoke|rotate-token|revoke-token> --agent <uid> [--login <login>] [--fullname <name>] [--permission <permission>]');
    console.log('  agent-smith memory reembed [--from-model <model>]');
    console.log('  agent-smith event reembed [--from-model <model>] [--max-rpm <requests>] [--batch <size>]');
  }

  static #resolveCommand(group, action)
  {
    if (group === 'admin') return action === 'add-user' ? AdminAddUserCommand : null;
    if (group === 'account')
    {
      return ['add', 'list', 'set-name', 'grant', 'revoke', 'rotate-token', 'revoke-token'].includes(action) ? AccountCommand : null;
    }
    if (group === 'event')
    {
      return { reembed: EventReembedCommand }[action] ?? null;
    }

    if (group === 'memory')
    {
      return { reembed: MemoryReembedCommand }[action] ?? null;
    }

    if (group !== 'agent')
    {
      return null;
    }

    return {
      list: AgentListCommand,
      show: AgentShowCommand,
      add: AgentAddCommand,
      update: AgentUpdateCommand,
      'import-config': AgentImportConfigCommand,
    }[action] ?? null;
  }

  static #configureDatabase()
  {
    dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });
    const env = process.env;
    const database = String(env.AGENT_PG_DB ?? '').trim();

    if (!database)
    {
      throw new Error('Missing PostgreSQL configuration in environment variables or the root .env.');
    }

    DbManager.addDatabase({
      name: database,
      host: env.AGENT_PG_HOST,
      port: Number(env.AGENT_PG_PORT),
      user: env.AGENT_PG_USER,
      password: env.AGENT_PG_PASSWORD,
      database,
      poolSize: Number(env.AGENT_PG_POOL_SIZE ?? 20),
    });

    return database;
  }

  static async runCli(argv = process.argv.slice(2))
  {
    const Command = AgentSmithCli.#resolveCommand(String(argv[0] ?? '').trim(), String(argv[1] ?? '').trim());
    let database = null;

    if (!Command)
    {
      AgentSmithCli.#printUsage();
      process.exitCode = 1;
      return;
    }

    try
    {
      database = AgentSmithCli.#configureDatabase();
      await new Command().run(argv.slice(Command === AccountCommand ? 1 : 2));
    }
    catch (error)
    {
      const code = String(error?.originalError?.originalError?.code ?? error?.originalError?.code ?? error?.code ?? '');

      if (code === '23505')
      {
        console.error(Command === AccountCommand
          ? 'Operation failed: duplicate account login for this agent.'
          : 'Operation failed: duplicate agent uid.');
      }
      else if (String(error?.message ?? '').startsWith('missing_required_option:'))
      {
        console.error(`Missing required option: --${String(error.message).split(':')[1]}`);
        AgentSmithCli.#printUsage();
      }
      else
      {
        console.error(error?.message ?? String(error));
      }

      process.exitCode = 1;
    }
    finally
    {
      DbManager.releaseAllConnections();

      if (database && DbManager._databases.has(database))
      {
        await DbManager.removeDatabase(database);
      }
    }
  }
}

await AgentSmithCli.runCli();
