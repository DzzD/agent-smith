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

export class CoreAgentCalendarSchedule extends DbObject
{
    _id;
    _agentUuid;
    _instructions;
    _replyTo;
    _schedule;
    _nextAt;
    _remaining;
    _running;
    __id;
    __agentUuid;
    __instructions;
    __replyTo;
    __schedule;
    __nextAt;
    __remaining;
    __running;


    constructor(connectionUid = null)
    {
        super(connectionUid);

        this._databaseName = 'agent_smith';
        this._schema = 'public';
        this._tableName = 'calendar_schedule';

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
                    foreignKey: "public.agent.uuid"
                },
           instructions:
                {
                    columnName: "instructions",
                    attributeName: "_instructions",
                    isPrimaryKey: false,
                    dataType: "text",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: null
                },
           reply_to:
                {
                    columnName: "reply_to",
                    attributeName: "_replyTo",
                    isPrimaryKey: false,
                    dataType: "jsonb",
                    isNullable: true,
                    defaultValue: null,
                    foreignKey: null
                },
           schedule:
                {
                    columnName: "schedule",
                    attributeName: "_schedule",
                    isPrimaryKey: false,
                    dataType: "jsonb",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: null
                },
           next_at:
                {
                    columnName: "next_at",
                    attributeName: "_nextAt",
                    isPrimaryKey: false,
                    dataType: "timestamp with time zone",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: null
                },
           remaining:
                {
                    columnName: "remaining",
                    attributeName: "_remaining",
                    isPrimaryKey: false,
                    dataType: "integer",
                    isNullable: true,
                    defaultValue: null,
                    foreignKey: null
                },
           running:
                {
                    columnName: "running",
                    attributeName: "_running",
                    isPrimaryKey: false,
                    dataType: "boolean",
                    isNullable: false,
                    defaultValue: "false",
                    foreignKey: null
                }
        };


        this._primaryKeys = ['id'];


        this._id = null;
        this.__id = null;

        this._agentUuid = null;
        this.__agentUuid = null;

        this._instructions = null;
        this.__instructions = null;

        this._replyTo = null;
        this.__replyTo = null;

        this._schedule = null;
        this.__schedule = null;

        this._nextAt = null;
        this.__nextAt = null;

        this._remaining = null;
        this.__remaining = null;

        this._running = null;
        this.__running = null;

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

    get instructions()
    {
        return this._instructions;
    }

    set instructions(instructions)
    {
        this._instructions = instructions;
    }

    get replyTo()
    {
        return this._replyTo;
    }

    set replyTo(replyTo)
    {
        this._replyTo = replyTo;
    }

    get schedule()
    {
        return this._schedule;
    }

    set schedule(schedule)
    {
        this._schedule = schedule;
    }

    get nextAt()
    {
        return this._nextAt;
    }

    set nextAt(nextAt)
    {
        this._nextAt = nextAt;
    }

    get remaining()
    {
        return this._remaining;
    }

    set remaining(remaining)
    {
        this._remaining = remaining;
    }

    get running()
    {
        return this._running;
    }

    set running(running)
    {
        this._running = running;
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

}