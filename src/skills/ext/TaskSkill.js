import { AgentSkill } from '../../AgentSkill.js';

export class TaskSkill extends AgentSkill
{
  constructor({ taskInput })
  {
    super();
    this.taskInput = taskInput;
    this.description = 'Delegate independent work to separate agent streams and receive the results in this turn.';
    this.tools = [{
      type: 'function',
      name: 'create_task',
      description: 'Run a delegated task and wait for its result. Call several in the same batch for parallel work.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', maxLength: 80, description: 'Short, user-facing task name in the user’s language.' },
          instructions: { type: 'string', description: 'Self-contained instructions for the child task.' },
          context: { type: 'string', description: 'Optional background. The parent conversation is not copied.' },
          files: { type: 'array', items: { type: 'string' }, maxItems: 8, description: 'Temporary file names to copy from the parent stream.' },
        },
        required: ['name', 'instructions'],
        additionalProperties: false,
      },
    }];
  }

  get usage()
  {
    return `
    - Give each task a short, descriptive name in the user's language (e.g. « Comparer les devis »). It is displayed in the parent’s progress.
    - Batch independent create_task calls in one turn. Each returns its own result; do not use Calendar for synchronous delegation.
    - Supply all necessary background explicitly. The child does not inherit the parent history or its temporary files.
    - To share files, pass up to eight parent-stream temporary file names in files. The child gets private copies with the same names.
    - Changes to those copies do not affect the parent. To return a modified copy, explicitly include it in the final result's files.
    - In a delegated task, finish with yield_until_next_event and a text result. Do not deliver the result via a communication channel.
    - To return files, pass their temporary names in files on yield_until_next_event. Mentioning a name in result alone does not preserve it.
    - Use the returned tempFileName in the parent. Child files not selected for export are discarded.
    - Report failures or incomplete work in the result rather than guessing or repeatedly delegating the same work.
    `;
  }

  getHumanReadableToolAction(toolName, args = {})
  {
    if (toolName !== 'create_task') return super.getHumanReadableToolAction(toolName, args);
    return this.#taskName(args?.name).slice(0, 80) || 'create task';
  }

  #taskName(name)
  {
    return typeof name === 'string' ? name.replace(/[\s\p{Cc}]+/gu, ' ').trim() : '';
  }

  async create_task({ name, instructions, context, files }, parent)
  {
    name = this.#taskName(name);
    if (!name || name.length > 80) throw new Error('Provide a task name between 1 and 80 characters.');
    if (instructions.length > 12000 || (context?.length ?? 0) > 12000)
    {
      throw new Error('Instructions and context are limited to 12000 characters each.');
    }
    return await this.taskInput.delegate({ name, instructions, context, files }, parent);
  }
}
