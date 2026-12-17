import { AgentScreen } from '../base/AgentScreen.js';

export class InformationScreen extends AgentScreen
{
  static appcoreClass = 'components.information.information-screen';
  static appcoreCss = 'components.information.information-screen';
  #requestedAgent;
  #detailsResize;

  async onLoad()
  {
    await super.onLoad();
    this.find('[data-change-avatar]').addEventListener('click', ({ currentTarget }) =>
    {
      if (currentTarget.getAttribute('aria-disabled') === 'false') this.find('[data-avatar-input]').click();
    });
    this.find('[data-avatar-input]').addEventListener('change', event => this.saveAvatar(event.currentTarget));
    this.find('[data-remove-avatar]').addEventListener('click', () => this.changeAvatar(agent => this.sharedData.removeAgentAvatar(agent)));
    const details = this.find('[data-details]');
    this.#detailsResize = new ResizeObserver(([{ contentRect: { height } }]) =>
    {
      if (height > 0) details.style.setProperty('--agent-avatar-size', `${height}px`);
    });
    this.#detailsResize.observe(details.querySelector('dl'));
  }

  onUnload()
  {
    this.#detailsResize?.disconnect();
    super.onUnload();
  }

  activate(agent, avatarVersion = null)
  {
    this.#requestedAgent = agent.uuid;
    return this.loadContent(async signal =>
    {
      try { return await this.sharedData.agentInformation(agent, signal); }
      catch (error) { return { error: error.message }; }
    }, information =>
    {
      this.setAgent(agent);
      this.find('[data-details]').hidden = Boolean(information.error);
      const profilePrompt = information.profilePrompt ?? '';
      const profileText = this.find('[data-profile-prompt]');
      this.#renderProfilePrompt(profileText, profilePrompt);
      profileText.hidden = !profilePrompt;
      const profileStatus = this.find('[data-profile-status]');
      profileStatus.textContent = information.error ? 'Profile prompt unavailable.' : 'This agent did not return a profile prompt.';
      profileStatus.hidden = Boolean(profilePrompt);
      this.#renderSkills(information.skills);
      const change = this.find('[data-change-avatar]');
      change.setAttribute('aria-disabled', String(!information.canEditAvatar));
      change.tabIndex = information.canEditAvatar ? 0 : -1;
      const label = information.canEditAvatar ? (information.hasAvatar ? 'Replace avatar' : 'Choose avatar') : 'Agent avatar';
      change.setAttribute('aria-label', label);
      change.title = information.canEditAvatar ? label : '';
      this.find('[data-remove-avatar]').hidden = !information.canEditAvatar || !information.hasAvatar;
      if (information.error) this.find('[data-connection-error]').textContent = information.error;
      else
      {
        this.find('[data-connection-error]').textContent = '';
        this.find('[data-name]').textContent = information.name;
        this.find('[data-uid]').textContent = information.uid;
        this.find('[data-uuid]').textContent = information.uuid;
        this.find('[data-public-url]').textContent = information.publicUrl ?? '';
        this.find('[data-public-url-label]').hidden = !information.publicUrl;
        this.find('[data-public-url]').hidden = !information.publicUrl;
        this.updateAvatar(agent, information.hasAvatar, avatarVersion);
      }
      this.sharedData.setScreen('information', agent);
    });
  }

  #renderProfilePrompt(element, prompt)
  {
    element.replaceChildren(...(prompt.match(/[^\n]*\n|[^\n]+$/g) ?? []).map(line =>
    {
      const row = element.ownerDocument.createElement('span');
      let indent = 0;
      for (const character of line.match(/^[ \t]*/)[0]) indent += character === '\t' ? 8 - indent % 8 : 1;
      row.style.setProperty('--prompt-indent', `${indent}ch`);
      row.textContent = line;
      return row;
    }));
  }

  #renderSkills(skills)
  {
    const status = this.find('[data-skill-status]');
    const list = this.find('[data-skill-list]');
    const available = Array.isArray(skills);
    const ordered = available ? [...skills.filter(skill => !skill.loadOnDemand), ...skills.filter(skill => skill.loadOnDemand)] : [];
    const template = this.find('[data-skill-template]');
    list.replaceChildren(...ordered.map(({ name, description, loadOnDemand }) =>
    {
      const item = template.content.firstElementChild.cloneNode(true);
      item.querySelector('[data-skill-name]').textContent = `${name}:`;
      const mode = item.querySelector('[data-skill-mode]');
      mode.dataset.skillMode = loadOnDemand ? 'on-demand' : 'always-active';
      mode.textContent = loadOnDemand ? 'On demand' : 'Always active';
      const summary = item.querySelector('[data-skill-description]');
      summary.textContent = description ?? '';
      summary.hidden = !description;
      return item;
    }));
    list.hidden = !ordered.length;
    status.hidden = Boolean(ordered.length);
    status.textContent = available ? 'No skills registered.' : 'Skill list unavailable.';
  }

  updateAvatar(agent, exists, version)
  {
    const image = this.find('[data-avatar]');
    image.hidden = !exists;
    this.find('[data-avatar-placeholder]').hidden = exists;
    if (exists)
    {
      const url = new URL(this.sharedData.agentAvatarUrl(agent));
      if (version) url.searchParams.set('v', version);
      image.src = url.href;
    }
    else image.removeAttribute('src');
  }

  async saveAvatar(input)
  {
    const [file] = input.files;
    input.value = '';
    if (!file) return;
    await this.changeAvatar(async agent =>
    {
      if (file.size > 2 * 1024 * 1024) throw new Error('Choose an image no larger than 2 MB.');
      const reader = new FileReader();
      const content = await new Promise((resolve, reject) =>
      {
        reader.addEventListener('load', () => resolve(reader.result.split(',')[1]));
        reader.addEventListener('error', () => reject(new Error('Unable to read the image.')));
        reader.readAsDataURL(file);
      });
      await this.sharedData.saveAgentAvatar(agent, file.type, content);
    });
  }

  async changeAvatar(action)
  {
    const agent = this.agent;
    const change = this.find('[data-change-avatar]');
    const remove = this.find('[data-remove-avatar]');
    if (change.disabled || change.getAttribute('aria-disabled') !== 'false') return;
    const focused = document.activeElement === change || document.activeElement === remove;
    const message = this.find('[data-message]');
    change.disabled = remove.disabled = true;
    message.textContent = '';
    try
    {
      await action(agent);
      if (this.#requestedAgent === agent.uuid && !this.node.hidden) await this.activate(agent, Date.now());
    }
    catch (error)
    {
      if (this.#requestedAgent === agent.uuid && !this.node.hidden) message.textContent = error.message;
    }
    finally
    {
      change.disabled = remove.disabled = false;
      if (focused && this.#requestedAgent === agent.uuid && !this.node.hidden && document.activeElement === document.body) change.focus();
    }
  }
}
