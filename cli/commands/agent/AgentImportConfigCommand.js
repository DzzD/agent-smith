import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { AgentConfig } from '../../../src/AgentConfig.js';
import { AgentAgent } from '../../../src/app/db/models/AgentAgent.js';
import { AgentAgentConfig } from '../../../src/app/db/models/AgentAgentConfig.js';
import { AgentCommandUtils } from './AgentCommandUtils.js';

export class AgentImportConfigCommand
{
  async run(argv)
  {
    const options = AgentCommandUtils.parseOptions(argv);
    const uid = AgentCommandUtils.requiredOption(options, 'uid');
    const shared = fileURLToPath(new URL('../../../examples/.env', import.meta.url));
    const local = fileURLToPath(new URL('../../../examples/AgentSmith/.env', import.meta.url));
    const files = options.file ? [options.file] : [shared, local].filter(file => existsSync(file));
    const env = Object.assign({}, ...files.map(file => dotenv.parse(readFileSync(file))));
    const agent = await new AgentAgent().findIdentity({ uid });
    if (!agent) throw new Error(`Unknown agent uid: ${uid}`);
    await new AgentAgentConfig().importMissing(agent.uuid, AgentConfig.importSettings(env));
    console.log(`Configuration importée pour ${agent.uid}. Les valeurs déjà présentes sont conservées.`);
  }
}
