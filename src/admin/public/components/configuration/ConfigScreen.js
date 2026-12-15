import { AgentScreen } from '../base/AgentScreen.js';

export class ConfigScreen extends AgentScreen
{
  async onLoad()
  {
    await super.onLoad();
    this.find('[data-add]').addEventListener('click', event => this.editor.edit(null, this.agent, event.currentTarget));
    this.editor.node.addEventListener('saved-setting', () => this.activate(this.agent));
  }

  get grid()
  {
    return this.getChild('::grid');
  }

  get editor()
  {
    return this.getChild('::editor');
  }

  activate(agent)
  {
    return this.loadContent(signal => this.sharedData.listConfig(agent, signal), rows =>
    {
      this.setAgent(agent);
      this.find('[data-context]').hidden = false;
      if (!agent) this.find('[data-agent-name]').textContent = 'General';
      this.find('[data-agent-connection]').hidden = !agent;
      const canEdit = this.sharedData.user?.is_admin && agent?.known !== false;
      this.find('[data-config-footer]').hidden = !canEdit;
      this.find('[data-read-only]').hidden = agent?.known !== false;
      this.grid.setRows(rows, agent, canEdit);
      this.sharedData.setScreen('configuration', agent);
    });
  }

}
