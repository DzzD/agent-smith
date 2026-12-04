import { AgentAgent } from '../../../src/app/db/models/AgentAgent.js';
import { AgentCommandUtils } from './AgentCommandUtils.js';

export class AgentAddCommand
{
  async run(argv)
  {
    const options = AgentCommandUtils.parseOptions(argv);
    const agent = new AgentAgent();
    agent.uid = AgentCommandUtils.requiredOption(options, 'uid');
    agent.name = options.name == null ? null : String(options.name);
    await agent.save(true);
    console.log(`Agent added: ${agent.uid} (${agent.uuid})`);
  }
}