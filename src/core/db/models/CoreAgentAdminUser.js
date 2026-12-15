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
import { AgentAdminSession } from '../../../app/db/models/AgentAdminSession.js';

export class CoreAgentAdminUser extends DbObject
{
    _uuid;
    _login;
    _passwordHash;
    _isAdmin;
    _active;
    _createdAt;
    _displayName;
    _updatedAt;
    __uuid;
    __login;
    __passwordHash;
    __isAdmin;
    __active;
    __createdAt;
    __displayName;
    __updatedAt;


    constructor(connectionUid = null)
    {
        super(connectionUid);

        this._databaseName = 'agent_smith';
        this._schema = 'public';
        this._tableName = 'admin_user';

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
           password_hash:
                {
                    columnName: "password_hash",
                    attributeName: "_passwordHash",
                    isPrimaryKey: false,
                    dataType: "text",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: null
                },
           is_admin:
                {
                    columnName: "is_admin",
                    attributeName: "_isAdmin",
                    isPrimaryKey: false,
                    dataType: "boolean",
                    isNullable: false,
                    defaultValue: "false",
                    foreignKey: null
                },
           active:
                {
                    columnName: "active",
                    attributeName: "_active",
                    isPrimaryKey: false,
                    dataType: "boolean",
                    isNullable: false,
                    defaultValue: "true",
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
           display_name:
                {
                    columnName: "display_name",
                    attributeName: "_displayName",
                    isPrimaryKey: false,
                    dataType: "text",
                    isNullable: false,
                    defaultValue: "''::text",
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
                }
        };


        this._primaryKeys = ['uuid'];


        this._uuid = null;
        this.__uuid = null;

        this._login = null;
        this.__login = null;

        this._passwordHash = null;
        this.__passwordHash = null;

        this._isAdmin = null;
        this.__isAdmin = null;

        this._active = null;
        this.__active = null;

        this._createdAt = null;
        this.__createdAt = null;

        this._displayName = null;
        this.__displayName = null;

        this._updatedAt = null;
        this.__updatedAt = null;

    }

    get uuid()
    {
        return this._uuid;
    }

    set uuid(uuid)
    {
        this._uuid = uuid;
    }

    get login()
    {
        return this._login;
    }

    set login(login)
    {
        this._login = login;
    }

    get passwordHash()
    {
        return this._passwordHash;
    }

    set passwordHash(passwordHash)
    {
        this._passwordHash = passwordHash;
    }

    get isAdmin()
    {
        return this._isAdmin;
    }

    set isAdmin(isAdmin)
    {
        this._isAdmin = isAdmin;
    }

    get active()
    {
        return this._active;
    }

    set active(active)
    {
        this._active = active;
    }

    get createdAt()
    {
        return this._createdAt;
    }

    set createdAt(createdAt)
    {
        this._createdAt = createdAt;
    }

    get displayName()
    {
        return this._displayName;
    }

    set displayName(displayName)
    {
        this._displayName = displayName;
    }

    get updatedAt()
    {
        return this._updatedAt;
    }

    set updatedAt(updatedAt)
    {
        this._updatedAt = updatedAt;
    }

    async getAgentAdminSessions()
    {
        const adminSessions = new AgentAdminSession(this._connectionUid);
        const found = await adminSessions.search('"user_uuid" = $1', [this.uuid]);
        if(!found)
        {
            return null;
        }
        return adminSessions;
    }

}