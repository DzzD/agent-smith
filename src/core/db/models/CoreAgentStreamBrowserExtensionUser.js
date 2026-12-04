/**
 * AppCoreJS Framework
 * GENERATED PROJECT CORE MODEL
 * AUTO-GENERATED FILE - DO NOT EDIT MANUALLY
 * Generated from the project database schema by app-core.
 * This file may be regenerated at any time.
 * Copyright (c) 2026 Bruno Augier
 * Licensed under the MIT License
 */

import { DbObject } from '../../../app/db/DbObject.js';
import { AgentStream } from '../../../app/db/models/AgentStream.js';

export class CoreAgentStreamBrowserExtensionUser extends DbObject
{
    _streamUuid;
    _agentAccountUuid;
    _agentUuid;
    _title;
    __streamUuid;
    __agentAccountUuid;
    __agentUuid;
    __title;


    constructor(connectionUid = null)
    {
        super(connectionUid);

        this._databaseName = 'agent_smith';
        this._schema = 'public';
        this._tableName = 'stream_browser_extension_user';

        this._fields =
        {
           stream_uuid:
                {
                    columnName: 'stream_uuid',
                    attributeName: '_streamUuid',
                    isPrimaryKey: true,
                    dataType: 'uuid',
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: 'public.stream.agent_uuid'
                },
           agent_account_uuid:
                {
                    columnName: 'agent_account_uuid',
                    attributeName: '_agentAccountUuid',
                    isPrimaryKey: false,
                    dataType: 'uuid',
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: 'public.agent_account.agent_uuid'
                },
           agent_uuid:
                {
                    columnName: 'agent_uuid',
                    attributeName: '_agentUuid',
                    isPrimaryKey: false,
                    dataType: 'uuid',
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: 'public.agent_account.agent_uuid'
                },
           title:
                {
                    columnName: 'title',
                    attributeName: '_title',
                    isPrimaryKey: false,
                    dataType: 'text',
                    isNullable: true,
                    defaultValue: null,
                    foreignKey: null
                }
        };


        this._primaryKeys = ['stream_uuid'];


        this._streamUuid = null;
        this.__streamUuid = null;

        this._agentAccountUuid = null;
        this.__agentAccountUuid = null;

        this._agentUuid = null;
        this.__agentUuid = null;

        this._title = null;
        this.__title = null;
    }

    get streamUuid()
    {
        return this._streamUuid;
    }

    set streamUuid(streamUuid)
    {
        this._streamUuid = streamUuid;
    }

    get agentAccountUuid()
    {
        return this._agentAccountUuid;
    }

    set agentAccountUuid(agentAccountUuid)
    {
        this._agentAccountUuid = agentAccountUuid;
    }

    get browserExtensionUserUuid()
    {
        return this._agentAccountUuid;
    }

    set browserExtensionUserUuid(browserExtensionUserUuid)
    {
        this._agentAccountUuid = browserExtensionUserUuid;
    }

    get agentUuid()
    {
        return this._agentUuid;
    }

    set agentUuid(agentUuid)
    {
        this._agentUuid = agentUuid;
    }

    get title()
    {
        return this._title;
    }

    set title(title)
    {
        this._title = title;
    }

    async getAgentAccount()
    {
        const { AgentAccount } = await import('../../../app/db/models/AgentAccount.js');
        const account = new AgentAccount(this._connectionUid);
        const found = await account.search('"uuid" = $1', [this.agentAccountUuid]);

        if (!found)
        {
            return null;
        }

        await account.next();
        return account;
    }

    async getAgentBrowserExtensionUser()
    {
        return await this.getAgentAccount();
    }

    async getAgentBrowserExtensionUser2()
    {
        return await this.getAgentAccount();
    }

    async getAgentStream()
    {
        const stream = new AgentStream(this._connectionUid);
        const found = await stream.search('"uuid" = $1', [this.streamUuid]);

        if (!found)
        {
            return null;
        }

        await stream.next();
        return stream;
    }
}
