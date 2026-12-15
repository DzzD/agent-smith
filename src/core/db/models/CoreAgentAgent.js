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
import { AgentAccount } from '../../../app/db/models/AgentAccount.js';
import { AgentCalendarSchedule } from '../../../app/db/models/AgentCalendarSchedule.js';
import { AgentFile } from '../../../app/db/models/AgentFile.js';
import { AgentMemory } from '../../../app/db/models/AgentMemory.js';
import { AgentStream } from '../../../app/db/models/AgentStream.js';

export class CoreAgentAgent extends DbObject
{
    _uuid;
    _uid;
    _name;
    _createdAt;
    _updatedAt;
    _shortMemory;
    _displayOrder;
    __uuid;
    __uid;
    __name;
    __createdAt;
    __updatedAt;
    __shortMemory;
    __displayOrder;


    constructor(connectionUid = null)
    {
        super(connectionUid);

        this._databaseName = 'agent_smith';
        this._schema = 'public';
        this._tableName = 'agent';

        this._fields =
        {
           uuid:
                {
                    columnName: "uuid",
                    attributeName: "_uuid",
                    isPrimaryKey: true,
                    dataType: "uuid",
                    isNullable: false,
                    defaultValue: "gen_random_uuid()",
                    foreignKey: null
                },
           uid:
                {
                    columnName: "uid",
                    attributeName: "_uid",
                    isPrimaryKey: false,
                    dataType: "text",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: null
                },
           name:
                {
                    columnName: "name",
                    attributeName: "_name",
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
           short_memory:
                {
                    columnName: "short_memory",
                    attributeName: "_shortMemory",
                    isPrimaryKey: false,
                    dataType: "jsonb",
                    isNullable: false,
                    defaultValue: "'[]'::jsonb",
                    foreignKey: null
                },
           display_order:
                {
                    columnName: "display_order",
                    attributeName: "_displayOrder",
                    isPrimaryKey: false,
                    dataType: "integer",
                    isNullable: true,
                    defaultValue: null,
                    foreignKey: null
                }
        };


        this._primaryKeys = ['uuid'];


        this._uuid = null;
        this.__uuid = null;

        this._uid = null;
        this.__uid = null;

        this._name = null;
        this.__name = null;

        this._createdAt = null;
        this.__createdAt = null;

        this._updatedAt = null;
        this.__updatedAt = null;

        this._shortMemory = null;
        this.__shortMemory = null;

        this._displayOrder = null;
        this.__displayOrder = null;

    }

    get uuid()
    {
        return this._uuid;
    }

    set uuid(uuid)
    {
        this._uuid = uuid;
    }

    get uid()
    {
        return this._uid;
    }

    set uid(uid)
    {
        this._uid = uid;
    }

    get name()
    {
        return this._name;
    }

    set name(name)
    {
        this._name = name;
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

    get shortMemory()
    {
        return this._shortMemory;
    }

    set shortMemory(shortMemory)
    {
        this._shortMemory = shortMemory;
    }

    get displayOrder()
    {
        return this._displayOrder;
    }

    set displayOrder(displayOrder)
    {
        this._displayOrder = displayOrder;
    }

    async getAgentAccounts()
    {
        const agentAccounts = new AgentAccount(this._connectionUid);
        const found = await agentAccounts.search('"agent_uuid" = $1', [this.uuid]);
        if(!found)
        {
            return null;
        }
        return agentAccounts;
    }

    async getAgentCalendarSchedules()
    {
        const calendarSchedules = new AgentCalendarSchedule(this._connectionUid);
        const found = await calendarSchedules.search('"agent_uuid" = $1', [this.uuid]);
        if(!found)
        {
            return null;
        }
        return calendarSchedules;
    }

    async getAgentFiles()
    {
        const files = new AgentFile(this._connectionUid);
        const found = await files.search('"agent_uuid" = $1', [this.uuid]);
        if(!found)
        {
            return null;
        }
        return files;
    }

    async getAgentMemorys()
    {
        const memorys = new AgentMemory(this._connectionUid);
        const found = await memorys.search('"agent_uuid" = $1', [this.uuid]);
        if(!found)
        {
            return null;
        }
        return memorys;
    }

    async getAgentStreams()
    {
        const streams = new AgentStream(this._connectionUid);
        const found = await streams.search('"agent_uuid" = $1', [this.uuid]);
        if(!found)
        {
            return null;
        }
        return streams;
    }

}