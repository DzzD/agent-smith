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
import { AgentAgent } from '../../../app/db/models/AgentAgent.js';
import { AgentConfigSetting } from '../../../app/db/models/AgentConfigSetting.js';

export class CoreAgentAgentConfig extends DbObject
{
    _agentUuid;
    _key;
    _value;
    _createdAt;
    _updatedAt;
    _uuid;
    __agentUuid;
    __key;
    __value;
    __createdAt;
    __updatedAt;
    __uuid;


    constructor(connectionUid = null)
    {
        super(connectionUid);

        this._databaseName = 'agent_smith';
        this._schema = 'public';
        this._tableName = 'agent_config';

        this._fields =
        {
           agent_uuid:
                {
                    columnName: "agent_uuid",
                    attributeName: "_agentUuid",
                    isPrimaryKey: true,
                    dataType: "uuid",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: "public.agent.uuid"
                },
           key:
                {
                    columnName: "key",
                    attributeName: "_key",
                    isPrimaryKey: true,
                    dataType: "text",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: "public.config_setting.key"
                },
           value:
                {
                    columnName: "value",
                    attributeName: "_value",
                    isPrimaryKey: false,
                    dataType: "jsonb",
                    isNullable: false,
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


        this._primaryKeys = ['agent_uuid', 'key'];


        this._agentUuid = null;
        this.__agentUuid = null;

        this._key = null;
        this.__key = null;

        this._value = null;
        this.__value = null;

        this._createdAt = null;
        this.__createdAt = null;

        this._updatedAt = null;
        this.__updatedAt = null;

        this._uuid = null;
        this.__uuid = null;

    }

    get agentUuid()
    {
        return this._agentUuid;
    }

    set agentUuid(agentUuid)
    {
        this._agentUuid = agentUuid;
    }

    get key()
    {
        return this._key;
    }

    set key(key)
    {
        this._key = key;
    }

    get value()
    {
        return this._value;
    }

    set value(value)
    {
        this._value = value;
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

    async getAgentAgent()
    {
        const agent = new AgentAgent(this._connectionUid);
        const found = await agent.search('"uuid" = $1', [this.agentUuid]);
        if(!found)
        {
            return null;
        }
        await agent.next();
        return agent;
    }

    async getAgentConfigSetting()
    {
        const configSetting = new AgentConfigSetting(this._connectionUid);
        const found = await configSetting.search('"key" = $1', [this.key]);
        if(!found)
        {
            return null;
        }
        await configSetting.next();
        return configSetting;
    }

}