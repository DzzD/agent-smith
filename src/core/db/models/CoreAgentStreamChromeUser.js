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
import { AgentChromeUser } from '../../../app/db/models/AgentChromeUser.js';
import { AgentStream } from '../../../app/db/models/AgentStream.js';

export class CoreAgentStreamChromeUser extends DbObject
{
    _streamUuid;
    _chromeUserUuid;
    _agentUuid;
    _title;
    __streamUuid;
    __chromeUserUuid;
    __agentUuid;
    __title;


    constructor(connectionUid = null)
    {
        super(connectionUid);

        this._databaseName = 'agent_smith';
        this._schema = 'public';
        this._tableName = 'stream_chrome_user';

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
           chrome_user_uuid:
                {
                    columnName: "chrome_user_uuid",
                    attributeName: "_chromeUserUuid",
                    isPrimaryKey: false,
                    dataType: "uuid",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: "public.chrome_user.agent_uuid"
                },
           agent_uuid:
                {
                    columnName: "agent_uuid",
                    attributeName: "_agentUuid",
                    isPrimaryKey: false,
                    dataType: "uuid",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: "public.chrome_user.agent_uuid"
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
                }
        };


        this._primaryKeys = ['stream_uuid'];


        this._streamUuid = null;
        this.__streamUuid = null;

        this._chromeUserUuid = null;
        this.__chromeUserUuid = null;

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

    get chromeUserUuid()
    {
        return this._chromeUserUuid;
    }

    set chromeUserUuid(chromeUserUuid)
    {
        this._chromeUserUuid = chromeUserUuid;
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

    async getAgentChromeUser()
    {
        const chromeUser = new AgentChromeUser(this._connectionUid);
        const found = await chromeUser.search('"agent_uuid" = $1', [this.agentUuid]);
        if(!found)
        {
            return null;
        }
        await chromeUser.next();
        return chromeUser;
    }

    async getAgentChromeUser2()
    {
        const chromeUser = new AgentChromeUser(this._connectionUid);
        const found = await chromeUser.search('"agent_uuid" = $1', [this.chromeUserUuid]);
        if(!found)
        {
            return null;
        }
        await chromeUser.next();
        return chromeUser;
    }

    async getAgentStream()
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

}