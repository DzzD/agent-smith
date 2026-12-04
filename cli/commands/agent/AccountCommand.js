import { randomBytes } from 'node:crypto';
import { AgentAccount } from '../../../src/app/db/models/AgentAccount.js';
import { AgentCommandUtils } from './AgentCommandUtils.js';

export class AccountCommand
{
  async run(argv)
  {
    const [action, ...args] = argv;
    const options = AgentCommandUtils.parseOptions(args);
    const agent = AgentCommandUtils.requiredOption(options, 'agent');

    if (action === 'list')
    {
      console.table(await AgentAccount.list(agent));
      return;
    }

    const login = AgentCommandUtils.requiredOption(options, 'login');
    if (!AgentAccount.isValidLogin(login)) throw new Error('Invalid account login.');

    if (action === 'set-name' || action === 'add')
    {
      const fullName = AgentCommandUtils.requiredOption(options, 'fullname');
      if ([...fullName].length > 120 || fullName.includes('\0'))
      {
        throw new Error('Full name must be at most 120 characters and cannot contain NUL.');
      }
      if (action === 'set-name')
      {
        if (!await AgentAccount.updateFullName(agent, login, fullName)) throw new Error('Agent or account not found.');
        console.log(`account updated: ${login}`);
        return;
      }

      const token = randomBytes(32).toString('hex');
      const tokenHash = AgentAccount.hashToken(token);
      const created = await AgentAccount.add(agent, login, tokenHash, fullName);
      if (!created) throw new Error('Agent not found.');
      console.log(token);
      return;
    }

    if (action === 'grant' || action === 'revoke')
    {
      const permission = AgentCommandUtils.requiredOption(options, 'permission');
      if (!AgentAccount.isValidPermission(permission)) throw new Error('Invalid account permission.');
      const updated = action === 'grant'
        ? await AgentAccount.grantPermission(agent, login, permission)
        : await AgentAccount.revokePermission(agent, login, permission);
      if (!updated) throw new Error('Agent or account not found.');
      console.log(action === 'grant'
        ? `account permission granted: ${login} ${permission}`
        : `account permission revoked: ${login} ${permission}`);
      return;
    }

    if (action === 'rotate-token' || action === 'revoke-token')
    {
      const token = action === 'revoke-token' ? null : randomBytes(32).toString('hex');
      const tokenHash = token ? AgentAccount.hashToken(token) : null;
      const updated = await AgentAccount.updateToken(agent, login, tokenHash);
      if (!updated) throw new Error('Agent or account not found.');
      if (token) console.log(token);
      else console.log(`account token revoked: ${login}`);
      return;
    }

    throw new Error(`Unknown account action: ${action}`);
  }
}
