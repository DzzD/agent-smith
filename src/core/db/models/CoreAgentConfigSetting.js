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
import { AgentConfigGroup } from '../../../app/db/models/AgentConfigGroup.js';
import { AgentAgentConfig } from '../../../app/db/models/AgentAgentConfig.js';
import { AgentGlobalConfig } from '../../../app/db/models/AgentGlobalConfig.js';

export class CoreAgentConfigSetting extends DbObject
{
    _key;
    _description;
    _groupKey;
    _sortOrder;
    _createdAt;
    _updatedAt;
    _uuid;
    __key;
    __description;
    __groupKey;
    __sortOrder;
    __createdAt;
    __updatedAt;
    __uuid;


    constructor(connectionUid = null)
    {
        super(connectionUid);

        this._databaseName = 'agent_smith';
        this._schema = 'public';
        this._tableName = 'config_setting';

        this._fields =
        {
           key:
                {
                    columnName: "key",
                    attributeName: "_key",
                    isPrimaryKey: true,
                    dataType: "text",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: null
                },
           description:
                {
                    columnName: "description",
                    attributeName: "_description",
                    isPrimaryKey: false,
                    dataType: "text",
                    isNullable: false,
                    defaultValue: "''::text",
                    foreignKey: null
                },
           group_key:
                {
                    columnName: "group_key",
                    attributeName: "_groupKey",
                    isPrimaryKey: false,
                    dataType: "text",
                    isNullable: true,
                    defaultValue: null,
                    foreignKey: "public.config_group.key"
                },
           sort_order:
                {
                    columnName: "sort_order",
                    attributeName: "_sortOrder",
                    isPrimaryKey: false,
                    dataType: "integer",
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


        this._primaryKeys = ['key'];


        this._key = null;
        this.__key = null;

        this._description = null;
        this.__description = null;

        this._groupKey = null;
        this.__groupKey = null;

        this._sortOrder = null;
        this.__sortOrder = null;

        this._createdAt = null;
        this.__createdAt = null;

        this._updatedAt = null;
        this.__updatedAt = null;

        this._uuid = null;
        this.__uuid = null;

    }

    get key()
    {
        return this._key;
    }

    set key(key)
    {
        this._key = key;
    }

    get description()
    {
        return this._description;
    }

    set description(description)
    {
        this._description = description;
    }

    get groupKey()
    {
        return this._groupKey;
    }

    set groupKey(groupKey)
    {
        this._groupKey = groupKey;
    }

    get sortOrder()
    {
        return this._sortOrder;
    }

    set sortOrder(sortOrder)
    {
        this._sortOrder = sortOrder;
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

    async getAgentConfigGroup()
    {
        const configGroup = new AgentConfigGroup(this._connectionUid);
        const found = await configGroup.search('"key" = $1', [this.groupKey]);
        if(!found)
        {
            return null;
        }
        await configGroup.next();
        return configGroup;
    }

    async getAgentAgentConfigs()
    {
        const agentConfigs = new AgentAgentConfig(this._connectionUid);
        const found = await agentConfigs.search('"key" = $1', [this.key]);
        if(!found)
        {
            return null;
        }        
        return agentConfigs;
    }

    async getAgentGlobalConfigs()
    {
        const globalConfigs = new AgentGlobalConfig(this._connectionUid);
        const found = await globalConfigs.search('"key" = $1', [this.key]);
        if(!found)
        {
            return null;
        }        
        return globalConfigs;
    }

}