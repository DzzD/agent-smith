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

export class CoreAgentAdminAgentConnection extends DbObject
{
    _agentUuid;
    _uid;
    _name;
    _endpoint;
    _login;
    _accessToken;
    _createdAt;
    _updatedAt;
    _displayOrder;
    _uuid;
    __agentUuid;
    __uid;
    __name;
    __endpoint;
    __login;
    __accessToken;
    __createdAt;
    __updatedAt;
    __displayOrder;
    __uuid;


    constructor(connectionUid = null)
    {
        super(connectionUid);

        this._databaseName = 'agent_smith';
        this._schema = 'public';
        this._tableName = 'admin_agent_connection';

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
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: null
                },
           endpoint:
                {
                    columnName: "endpoint",
                    attributeName: "_endpoint",
                    isPrimaryKey: false,
                    dataType: "text",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: null
                },
           login:
                {
                    columnName: "login",
                    attributeName: "_login",
                    isPrimaryKey: false,
                    dataType: "text",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: null
                },
           access_token:
                {
                    columnName: "access_token",
                    attributeName: "_accessToken",
                    isPrimaryKey: false,
                    dataType: "text",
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
           display_order:
                {
                    columnName: "display_order",
                    attributeName: "_displayOrder",
                    isPrimaryKey: false,
                    dataType: "integer",
                    isNullable: true,
                    defaultValue: null,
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


        this._primaryKeys = ['agent_uuid'];


        this._agentUuid = null;
        this.__agentUuid = null;

        this._uid = null;
        this.__uid = null;

        this._name = null;
        this.__name = null;

        this._endpoint = null;
        this.__endpoint = null;

        this._login = null;
        this.__login = null;

        this._accessToken = null;
        this.__accessToken = null;

        this._createdAt = null;
        this.__createdAt = null;

        this._updatedAt = null;
        this.__updatedAt = null;

        this._displayOrder = null;
        this.__displayOrder = null;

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

    get endpoint()
    {
        return this._endpoint;
    }

    set endpoint(endpoint)
    {
        this._endpoint = endpoint;
    }

    get login()
    {
        return this._login;
    }

    set login(login)
    {
        this._login = login;
    }

    get accessToken()
    {
        return this._accessToken;
    }

    set accessToken(accessToken)
    {
        this._accessToken = accessToken;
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

    get displayOrder()
    {
        return this._displayOrder;
    }

    set displayOrder(displayOrder)
    {
        this._displayOrder = displayOrder;
    }

    get uuid()
    {
        return this._uuid;
    }

    set uuid(uuid)
    {
        this._uuid = uuid;
    }

}