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

export class CoreAgentConfigGroup extends DbObject
{
    _key;
    _label;
    _displayOrder;
    _createdAt;
    _updatedAt;
    _uuid;
    __key;
    __label;
    __displayOrder;
    __createdAt;
    __updatedAt;
    __uuid;


    constructor(connectionUid = null)
    {
        super(connectionUid);

        this._databaseName = 'agent_smith';
        this._schema = 'public';
        this._tableName = 'config_group';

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
           label:
                {
                    columnName: "label",
                    attributeName: "_label",
                    isPrimaryKey: false,
                    dataType: "text",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: null
                },
           display_order:
                {
                    columnName: "display_order",
                    attributeName: "_displayOrder",
                    isPrimaryKey: false,
                    dataType: "integer",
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


        this._primaryKeys = ['key'];


        this._key = null;
        this.__key = null;

        this._label = null;
        this.__label = null;

        this._displayOrder = null;
        this.__displayOrder = null;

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

    get label()
    {
        return this._label;
    }

    set label(label)
    {
        this._label = label;
    }

    get displayOrder()
    {
        return this._displayOrder;
    }

    set displayOrder(displayOrder)
    {
        this._displayOrder = displayOrder;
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

    async getAgentConfigSettings()
    {
        const configSettings = new AgentConfigSetting(this._connectionUid);
        const found = await configSettings.search('"group_key" = $1', [this.key]);
        if(!found)
        {
            return null;
        }        
        return configSettings;
    }

}