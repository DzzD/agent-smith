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
import { AgentConfigSetting } from '../../../app/db/models/AgentConfigSetting.js';

export class CoreAgentGlobalConfig extends DbObject
{
    _key;
    _value;
    _createdAt;
    _updatedAt;
    _uuid;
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
        this._tableName = 'global_config';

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
                    foreignKey: "public.config_setting.key"
                },
           value:
                {
                    columnName: "value",
                    attributeName: "_value",
                    isPrimaryKey: false,
                    dataType: "jsonb",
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

        this._value = null;
        this.__value = null;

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