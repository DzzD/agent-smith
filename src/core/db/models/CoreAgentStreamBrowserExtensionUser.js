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
import { AgentAccount } from '../../../app/db/models/AgentAccount.js';

export class CoreAgentStreamBrowserExtensionUser extends DbObject
{
    _streamUuid;
    _agentAccountUuid;
    _agentUuid;
    _title;
    _createdAt;
    _updatedAt;
    _uuid;
    __streamUuid;
    __agentAccountUuid;
    __agentUuid;
    __title;
    __createdAt;
    __updatedAt;
    __uuid;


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
                    columnName: "stream_uuid",
                    attributeName: "_streamUuid",
                    isPrimaryKey: true,
                    dataType: "uuid",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: "public.stream.agent_uuid"
                },
           agent_account_uuid:
                {
                    columnName: "agent_account_uuid",
                    attributeName: "_agentAccountUuid",
                    isPrimaryKey: false,
                    dataType: "uuid",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: "public.agent_account.agent_uuid"
                },
           agent_uuid:
                {
                    columnName: "agent_uuid",
                    attributeName: "_agentUuid",
                    isPrimaryKey: false,
                    dataType: "uuid",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: "public.stream.agent_uuid"
                },
           title:
                {
                    columnName: "title",
                    attributeName: "_title",
                    isPrimaryKey: false,
                    dataType: "text",
                    isNullable: true,
                    defaultValue: null,
                    foreignKey: null
                },
           created_at:
                {
                    columnName: "created_at",
                    attributeName: "_createdAt",
                    isPrimaryKey: false,
                    dataType: "timestamp with time zone",
                    isNullable: false,
                    defaultValue: "now()",
                    foreignKey: null
                },
           updated_at:
                {
                    columnName: "updated_at",
                    attributeName: "_updatedAt",
                    isPrimaryKey: false,
                    dataType: "timestamp with time zone",
                    isNullable: false,
                    defaultValue: "now()",
                    foreignKey: null
                },
           uuid:
                {
                    columnName: "uuid",
                    attributeName: "_uuid",
                    isPrimaryKey: false,
                    dataType: "uuid",
                    isNullable: false,
                    defaultValue: "gen_random_uuid()",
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

        this._createdAt = null;
        this.__createdAt = null;

        this._updatedAt = null;
        this.__updatedAt = null;

        this._uuid = null;
        this.__uuid = null;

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

    get createdAt()
    {
        return this._createdAt;
    }

    set createdAt(createdAt)
    {
        this._createdAt = createdAt;
    }

    get updatedAt()
    {
        return this._updatedAt;
    }

    set updatedAt(updatedAt)
    {
        this._updatedAt = updatedAt;
    }

    get uuid()
    {
        return this._uuid;
    }

    set uuid(uuid)
    {
        this._uuid = uuid;
    }

    async getAgentStream()
    {
        const stream = new AgentStream(this._connectionUid);
        const found = await stream.search('"agent_uuid" = $1', [this.agentUuid]);
        if(!found)
        {
            return null;
        }
        await stream.next();
        return stream;
    }

    async getAgentStream2()
    {
        const stream = new AgentStream(this._connectionUid);
        const found = await stream.search('"agent_uuid" = $1', [this.streamUuid]);
        if(!found)
        {
            return null;
        }
        await stream.next();
        return stream;
    }

    async getAgentAccount()
    {
        const agentAccount = new AgentAccount(this._connectionUid);
        const found = await agentAccount.search('"agent_uuid" = $1', [this.agentAccountUuid]);
        if(!found)
        {
            return null;
        }
        await agentAccount.next();
        return agentAccount;
    }

}