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

export class CoreAgentEventTrigger extends DbObject
{
    _id;
    _agentUuid;
    _sourceStreamUuid;
    _watchedStreamUuid;
    _eventType;
    _filters;
    _description;
    _wakeUp;
    _expiresAt;
    _createdAt;
    __id;
    __agentUuid;
    __sourceStreamUuid;
    __watchedStreamUuid;
    __eventType;
    __filters;
    __description;
    __wakeUp;
    __expiresAt;
    __createdAt;


    constructor(connectionUid = null)
    {
        super(connectionUid);

        this._databaseName = 'agent_smith';
        this._schema = 'public';
        this._tableName = 'event_trigger';

        this._fields =
        {
           id:
                {
                    columnName: "id",
                    attributeName: "_id",
                    isPrimaryKey: true,
                    dataType: "uuid",
                    isNullable: false,
                    defaultValue: "gen_random_uuid()",
                    foreignKey: null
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
           source_stream_uuid:
                {
                    columnName: "source_stream_uuid",
                    attributeName: "_sourceStreamUuid",
                    isPrimaryKey: false,
                    dataType: "uuid",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: "public.stream.agent_uuid"
                },
           watched_stream_uuid:
                {
                    columnName: "watched_stream_uuid",
                    attributeName: "_watchedStreamUuid",
                    isPrimaryKey: false,
                    dataType: "uuid",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: "public.stream.uuid"
                },
           event_type:
                {
                    columnName: "event_type",
                    attributeName: "_eventType",
                    isPrimaryKey: false,
                    dataType: "text",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: null
                },
           filters:
                {
                    columnName: "filters",
                    attributeName: "_filters",
                    isPrimaryKey: false,
                    dataType: "jsonb",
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
                    defaultValue: null,
                    foreignKey: null
                },
           wake_up:
                {
                    columnName: "wake_up",
                    attributeName: "_wakeUp",
                    isPrimaryKey: false,
                    dataType: "boolean",
                    isNullable: false,
                    defaultValue: "true",
                    foreignKey: null
                },
           expires_at:
                {
                    columnName: "expires_at",
                    attributeName: "_expiresAt",
                    isPrimaryKey: false,
                    dataType: "timestamp with time zone",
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
                }
        };


        this._primaryKeys = ['id'];


        this._id = null;
        this.__id = null;

        this._agentUuid = null;
        this.__agentUuid = null;

        this._sourceStreamUuid = null;
        this.__sourceStreamUuid = null;

        this._watchedStreamUuid = null;
        this.__watchedStreamUuid = null;

        this._eventType = null;
        this.__eventType = null;

        this._filters = null;
        this.__filters = null;

        this._description = null;
        this.__description = null;

        this._wakeUp = null;
        this.__wakeUp = null;

        this._expiresAt = null;
        this.__expiresAt = null;

        this._createdAt = null;
        this.__createdAt = null;

    }

    get id()
    {
        return this._id;
    }

    set id(id)
    {
        this._id = id;
    }

    get agentUuid()
    {
        return this._agentUuid;
    }

    set agentUuid(agentUuid)
    {
        this._agentUuid = agentUuid;
    }

    get sourceStreamUuid()
    {
        return this._sourceStreamUuid;
    }

    set sourceStreamUuid(sourceStreamUuid)
    {
        this._sourceStreamUuid = sourceStreamUuid;
    }

    get watchedStreamUuid()
    {
        return this._watchedStreamUuid;
    }

    set watchedStreamUuid(watchedStreamUuid)
    {
        this._watchedStreamUuid = watchedStreamUuid;
    }

    get eventType()
    {
        return this._eventType;
    }

    set eventType(eventType)
    {
        this._eventType = eventType;
    }

    get filters()
    {
        return this._filters;
    }

    set filters(filters)
    {
        this._filters = filters;
    }

    get description()
    {
        return this._description;
    }

    set description(description)
    {
        this._description = description;
    }

    get wakeUp()
    {
        return this._wakeUp;
    }

    set wakeUp(wakeUp)
    {
        this._wakeUp = wakeUp;
    }

    get expiresAt()
    {
        return this._expiresAt;
    }

    set expiresAt(expiresAt)
    {
        this._expiresAt = expiresAt;
    }

    get createdAt()
    {
        return this._createdAt;
    }

    set createdAt(createdAt)
    {
        this._createdAt = createdAt;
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
        const found = await stream.search('"uuid" = $1', [this.watchedStreamUuid]);
        if(!found)
        {
            return null;
        }
        await stream.next();
        return stream;
    }

    async getAgentStream3()
    {
        const stream = new AgentStream(this._connectionUid);
        const found = await stream.search('"agent_uuid" = $1', [this.sourceStreamUuid]);
        if(!found)
        {
            return null;
        }
        await stream.next();
        return stream;
    }

}