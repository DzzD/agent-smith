import { AdminScreen } from './AdminScreen.js';
import { updateAgentConnectionIcon } from '../../js/agentConnectionStatus.js';

export class AgentScreen extends AdminScreen
{
  async onLoad()
  {
    await super.onLoad();
    this.subscribe('agent-status', () => this.updateConnectionIcon());
  }

  setAgent(agent)
  {
    this.agent = agent;
    this.find('[data-context]').hidden = !agent;
    this.find('[data-agent-name]').textContent = this.agentName || '';
    this.updateConnectionIcon();
  }

  updateConnectionIcon()
  {
    if (!this.agent) return;
    const icon = this.find('[data-agent-connection]');
    const label = updateAgentConnectionIcon(icon, this.sharedData.isAgentConnected(this.agent.uuid));
    const state = this.node.querySelector('[data-connection-state]');
    if (state) state.textContent = label;
  }

  get agentName()
  {
    return this.agent?.name || this.agent?.uid;
  }
}
