import { createInterface } from 'node:readline';
import { AgentCommandUtils } from '../agent/AgentCommandUtils.js';
import { AdminUser } from '../../../src/admin/db/models/AdminUser.js';

export class AdminAddUserCommand
{
  async run(argv)
  {
    const options = AgentCommandUtils.parseOptions(argv);
    const login = AgentCommandUtils.requiredOption(options, 'login');
    console.error('Saisis le mot de passe puis appuie sur Entrée.');
    const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
    let password = '';
    try
    {
      for await (const line of input)
      {
        password = line;
        break;
      }
    }
    finally
    {
      input.close();
    }
    const user = await new AdminUser().create(login, password, true);
    if (!user) throw new Error('Cet identifiant existe déjà.');
    console.log(`Compte administrateur créé : ${user.login}`);
  }
}
