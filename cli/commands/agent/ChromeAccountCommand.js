import { randomBytes } from 'node:crypto';
import { AgentChromeUser } from '../../../src/app/db/models/AgentChromeUser.js';
import { parseOptions, requiredOption } from './AgentCommandUtils.js';

export class ChromeAccountCommand
{
  async run(argv)
  {
    const [action, ...args] = argv;
    const options = parseOptions(args);
    const agent = requiredOption(options, 'agent');
    if (action === 'list')
    {
      console.table(await AgentChromeUser.list(agent));
      return;
    }

    const login = requiredOption(options, 'login');
    if (!AgentChromeUser.isValidLogin(login)) throw new Error('Invalid Chrome login.');
    let fullName;
    if (action === 'add' || action === 'set-name')
    {
      if (typeof options.fullname !== 'string') throw new Error('missing_required_option:fullname');
      fullName = requiredOption(options, 'fullname');
      if ([...fullName].length > 120 || fullName.includes('\0'))
      {
        throw new Error('Full name must be at most 120 characters and cannot contain NUL.');
      }
    }
    if (action === 'set-name')
    {
      if (!await AgentChromeUser.updateFullName(agent, login, fullName)) throw new Error('Agent or Chrome account not found.');
      console.log(`Chrome account updated: ${login}`);
      return;
    }
    const token = action === 'revoke' ? null : randomBytes(32).toString('hex');
    const tokenHash = token ? AgentChromeUser.hashToken(token) : null;
    const result = action === 'add'
      ? await AgentChromeUser.add(agent, login, tokenHash, fullName)
      : await AgentChromeUser.updateToken(agent, login, tokenHash);
    if (!result) throw new Error('Agent or Chrome account not found.');
    if (token) console.log(token);
    else console.log(`Chrome account revoked: ${login}`);
  }
}
