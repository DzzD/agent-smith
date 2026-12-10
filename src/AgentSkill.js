/**
 * This file is part of the Agent Smith project.
 * Copyright (c) 2026 Bruno Augier (DzzD).
 * Licensed under the MIT License.
 */
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { AgentUtils } from './AgentUtils.js';

export class AgentSkill
{
  static #validator = addFormats(new Ajv2020({ strict: false, strictNumbers: true, ownProperties: true, addUsedSchema: false }));
  static #compiledSchemas = new WeakMap();

  description = '';

  constructor()
  {
    this.agent = null;
    this.tools = [];
  }

  get name()
  {
    return this.constructor.name;
  }

  async load(context = {})
  {
    return null;
  }

  isLoaded(loadedSkillNames = new Set(), streamId = undefined)
  {
    if (!this.isInitialized(streamId))
    {
      return false;
    }

    if (this.loadOnDemand !== true)
    {
      return true;
    }

    return loadedSkillNames instanceof Set
      ? loadedSkillNames.has(this.name)
      : new Set(loadedSkillNames ?? []).has(this.name);
  }

  isInitialized(streamId = undefined)
  {
    return true;
  }

  getTools(streamId = undefined)
  {
    return this.tools;
  }

  getRuntimeStreamId(streamId, agentInput)
  {
    return streamId;
  }

  get keepToolCallsOnCompression()
  {
    return false;
  }

  processToolData(toolName)
  {
    return true;
  }

  getHumanReadableToolAction(toolName, args = {})
  {
    const humanReadableAction = args?.humanReadableAction ?? toolName.replaceAll('_', ' ');
    const humanReadableArg = args?.humanReadableArg ?? '';

    if (!humanReadableArg)
    {
      return humanReadableAction;
    }

    return `${humanReadableAction} (${humanReadableArg})`;
  }

  async execute(toolName, args = {}, context = {})
  {
    const tool = this.tools.find((tool) => tool.name === toolName);

    if (!tool)
    {
      throw new Error(`Unsupported tool: ${toolName}`);
    }

    args = this._validateToolArgs(tool, args, { trimStrings: true });

    if (typeof toolName !== 'string')
    {
      throw new Error(`Unsupported tool: ${toolName}`);
    }

    const handler = this[toolName];

    return await handler.call(this, args, context);
  }

  async _parseToolResult(result, callId, streamId, { agentInput, fitsResult })
  {
    const context = { agentInput };
    const hasError = result?.ok === false && result.error != null;
    let eventResult = await this._parseToolValue(result, callId, [], streamId, 'results', context);
    if (eventResult?.storedInTempFile) return hasError ? { ok: false, error: eventResult } : eventResult;

    const payload = hasError ? eventResult.error : eventResult;
    if (this.agent?.skills.has('TempFileManagerSkill') && !fitsResult(eventResult, payload))
    {
      const reference = await this._storeToolValue(AgentUtils.formatToolResult(eventResult), callId, [], streamId, 'results', context);
      eventResult = hasError ? { ok: false, error: reference } : reference;
    }
    return eventResult;
  }

  async _parseToolValue(value, callId, pathSegments = [], streamId = undefined, dataScope = 'results', context = {})
  {
    if (Array.isArray(value))
    {
      const serializedValue = JSON.stringify(value, null, 2).replace(/^[ \t]+/gm, '');

      if (serializedValue.length > this.agent.inlineToolMaxSize)
      {
        return await this._storeToolValue(serializedValue, callId, pathSegments, streamId, dataScope, context);
      }

      const output = [];

      for (let index = 0; index < value.length; index++)
      {
        output.push(await this._parseToolValue(value[index], callId, [...pathSegments, String(index)], streamId, dataScope, context));
      }

      return output;
    }

    if (typeof value === 'string')
    {
      if (value.length <= this.agent.inlineToolMaxSize)
      {
        return value;
      }

      return await this._storeToolValue(value, callId, pathSegments, streamId, dataScope, context);
    }

    if (typeof Buffer !== 'undefined' && Buffer.isBuffer(value))
    {
      return await this._storeToolBuffer(value, callId, pathSegments, streamId, 'Buffer', dataScope, context);
    }

    if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer)
    {
      return await this._storeToolBuffer(
        Buffer.from(value),
        callId,
        pathSegments,
        streamId,
        'ArrayBuffer',
        dataScope,
        context
      );
    }

    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(value))
    {
      const buffer = Buffer.from(
        value.buffer,
        value.byteOffset,
        value.byteLength
      );

      return await this._storeToolBuffer(
        buffer,
        callId,
        pathSegments,
        streamId,
        value.constructor?.name || 'TypedArray',
        dataScope,
        context
      );
    }

    if (value && typeof value === 'object')
    {
      const serializedValue = JSON.stringify(value, null, 2).replace(/^[ \t]+/gm, '');

      if (serializedValue.length > this.agent.inlineToolMaxSize)
      {
        return await this._storeToolValue(serializedValue, callId, pathSegments, streamId, dataScope, context);
      }

      const output = {};

      for (const [key, childValue] of Object.entries(value))
      {
        output[key] = await this._parseToolValue(childValue, callId, [...pathSegments, key], streamId, dataScope, context);
      }

      return output;
    }

    return value;
  }

  async _storeToolBuffer(buffer, callId, pathSegments, streamId = undefined, type = 'BinaryData', dataScope = 'results', context = {})
  {
    const tempFileManagerSkill = this.agent?.skills?.get('TempFileManagerSkill');

    if (!tempFileManagerSkill)
    {
      throw new Error('Cannot externalize binary tool data: TempFileManagerSkill is required.');
    }

    const rootPath = `internal/tool/${dataScope}/${callId}`;

    const tempFileName = pathSegments.length > 0
      ? `${rootPath}/${pathSegments.join('/')}.bin`
      : `${rootPath}/response.bin`;

    await tempFileManagerSkill.temp_file_remove({ tempFileName }, { ...context, streamId, eventUuid: context.eventUuid }).catch(() => {});
    await tempFileManagerSkill.temp_file_create({
      tempFileName,
      mimeType: 'application/octet-stream',
      description: `Externalized binary tool ${dataScope} value for call ${callId}`,
      owner: 'internal',
    }, { ...context, streamId, eventUuid: context.eventUuid });
    await tempFileManagerSkill.appendBuffer({
      tempFileName,
      data: buffer,
    }, { ...context, streamId, eventUuid: context.eventUuid });

    return {
      success: true,
      message: `Tool ${dataScope} data are available in ${tempFileName}.`,
      storedInTempFile: true,
      binaryData: true,
      type,
      tempFileName,
      byteLength: buffer.length,
    };
  }

  async _storeToolValue(value, callId, pathSegments, streamId = undefined, dataScope = 'results', context = {})
  {
    const tempFileManagerSkill = this.agent?.skills?.get('TempFileManagerSkill');

    if (!tempFileManagerSkill)
    {
      throw new Error('Cannot externalize tool data: TempFileManagerSkill is required.');
    }

    const rootPath = `internal/tool/${dataScope}/${callId}`;

    const tempFileName = `${rootPath}/${pathSegments.length > 0 ? pathSegments.join('/') : 'response'}.json`;

    await tempFileManagerSkill.temp_file_remove({ tempFileName }, { ...context, streamId, eventUuid: context.eventUuid }).catch(() => {});
    await tempFileManagerSkill.temp_file_create({
      tempFileName,
      mimeType: 'application/json',
      description: `Externalized oversized tool ${dataScope} value for call ${callId}`,
      owner: 'internal',
    }, { ...context, streamId, eventUuid: context.eventUuid });
    await tempFileManagerSkill.appendBuffer({
      tempFileName,
      data: Buffer.from(value, 'utf8'),
    }, { ...context, streamId, eventUuid: context.eventUuid });

    return {
      success: true,
      message: `Tool ${dataScope} data are available in ${tempFileName}.`,
      storedInTempFile: true,
      tempFileName,
      charCount: value.length,
    };
  }

  get usage()
  {
    return "";
  }

  get developerPrompt()
  {
    if(!this.usage)
    {
      console.log (this.constructor.name);
    }
    const toolList = this.tools.map((tool) => `- ${tool.name}`).join('\n');

    return [
      `Skill: ${this.name}`,
      `Description:`,
      this.description,
      '',
      `Functions:`,
      toolList,
      '',
      `Usage:`,
      this.usage.trim(),
    ].join('\n');
  }

  buildSkillNode({ loadOnDemand = false, streamId = undefined } = {})
  {
    const nameAttribute = AgentUtils.escapeXmlAttribute(this.name || 'skill');
    const modeAttribute = loadOnDemand ? 'loadOnDemand' : 'permanent';

    return [
      `  <skill name="${nameAttribute}" mode="${modeAttribute}">`,
      this.#wrapBlock('description', this.description ?? ''),
      '',
      this.#buildFunctionsBlock(streamId),
      '',
      this.#wrapBlock('rules', this.usage ?? ''),
      '  </skill>',
    ].join('\n');
  }

  #wrapBlock(tagName, content)
  {
    const text = AgentUtils.formatMultilineText(content || '');
    const lines = text ? text.split('\n') : [];

    if (!lines.length)
    {
      return [
        `    <${tagName}>`,
        '    </' + tagName + '>',
      ].join('\n');
    }

    return [
      `    <${tagName}>`,
      ...lines.map((line) => `      ${line}`),
      `    </${tagName}>`,
    ].join('\n');
  }

  #buildFunctionsBlock(streamId = undefined)
  {
    const tools = this.getTools(streamId);

    if (!Array.isArray(tools))
    {
      return [
        '    <functions>',
        '    </functions>',
      ].join('\n');
    }

    const lines = tools
      .map((tool) => typeof tool?.name === 'string' ? tool.name.trim() : '')
      .filter(Boolean)
      .map((name) => `      <function>${AgentUtils.escapeXmlText(name)}</function>`);

    return [
      '    <functions>',
      ...lines,
      '    </functions>',
    ].join('\n');
  }


  _invalidToolArgument(toolName, parameter, reason)
  {
    const tool = this.tools.find((tool) => tool.name === toolName);
    return this.#toolArgumentError(tool, parameter, reason);
  }

  #toolArgumentError(tool, parameter, reason, canOmit)
  {
    const required = tool.parameters.required?.includes(parameter);
    const retry = required
      ? 'Retry with a valid value for this required parameter. Do not omit it.'
      : canOmit !== false ? 'Retry without this parameter or provide a valid value.' : 'Retry with a valid value for this parameter.';
    return new Error(`Invalid parameter "${parameter}" for tool "${tool.name}": ${reason}. ${retry}`);
  }

  #canOmitArgument(validate, args, parameter)
  {
    const remainingArgs = { ...args };
    delete remainingArgs[parameter];
    return validate(remainingArgs);
  }

  _validateToolArgs(tool, args, { trimStrings = false } = {})
  {
    if (!args || typeof args !== 'object' || Array.isArray(args))
    {
      throw new Error(`Invalid arguments for tool "${tool.name}": expected a JSON object.`);
    }

    const schema = tool.parameters;
    let validate = AgentSkill.#compiledSchemas.get(schema);
    if (!validate)
    {
      validate = AgentSkill.#validator.compile(schema);
      // Keep only the weak cache so disconnected MCP sessions do not retain obsolete schemas.
      AgentSkill.#validator.removeSchema(schema);
      if (validate.$async)
      {
        throw new Error(`Asynchronous JSON Schema validation is not supported for tool "${tool.name}".`);
      }

      AgentSkill.#compiledSchemas.set(schema, validate);
    }

    // Preserve the native tool convention for top-level plain strings without changing MCP payloads.
    if (trimStrings)
    {
      args = { ...args };
      for (const [key, propertySchema] of Object.entries(schema.properties ?? {}))
      {
        if (propertySchema?.type === 'string' && Object.hasOwn(args, key) && typeof args[key] === 'string')
        {
          args[key] = args[key].trim();
          if (!args[key])
          {
            const canOmit = this.#canOmitArgument(validate, args, key);
            throw this.#toolArgumentError(tool, key, 'expected a non-empty string', canOmit);
          }
        }
      }
    }

    if (!validate(args))
    {
      const [issue] = validate.errors;
      const reason = AgentSkill.#validator.errorsText(validate.errors);
      const parameter = issue.instancePath.split('/')[1]?.replaceAll('~1', '/').replaceAll('~0', '~')
        ?? issue.params.missingProperty ?? issue.params.additionalProperty;

      if (parameter !== undefined)
      {
        throw this.#toolArgumentError(tool, parameter, reason, this.#canOmitArgument(validate, args, parameter));
      }

      throw new Error(`Invalid arguments for tool "${tool.name}": ${reason}.`);
    }

    return args;
  }
}
