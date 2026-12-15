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
import { AgentAdminUser } from '../../../app/db/models/AgentAdminUser.js';

export class CoreAgentAdminSession extends DbObject
{
    _tokenHash;
    _userUuid;
    _expiresAt;
    _createdAt;
    _updatedAt;
    _uuid;
    __tokenHash;
    __userUuid;
    __expiresAt;
    __createdAt;
    __updatedAt;
    __uuid;


    constructor(connectionUid = null)
    {
        super(connectionUid);

        this._databaseName = 'agent_smith';
        this._schema = 'public';
        this._tableName = 'admin_session';

        this._fields =
        {
           token_hash:
                {
                    columnName: "token_hash",
                    attributeName: "_tokenHash",
                    isPrimaryKey: true,
                    dataType: "text",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: null
                },
           user_uuid:
                {
                    columnName: "user_uuid",
                    attributeName: "_userUuid",
                    isPrimaryKey: false,
                    dataType: "uuid",
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: "public.admin_user.uuid"
                },
           expires_at:
                {
                    columnName: "expires_at",
                    attributeName: "_expiresAt",
                    isPrimaryKey: false,
                    dataType: "timestamp with time zone",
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


        this._primaryKeys = ['token_hash'];


        this._tokenHash = null;
        this.__tokenHash = null;

        this._userUuid = null;
        this.__userUuid = null;

        this._expiresAt = null;
        this.__expiresAt = null;

        this._createdAt = null;
        this.__createdAt = null;

        this._updatedAt = null;
        this.__updatedAt = null;

        this._uuid = null;
        this.__uuid = null;

    }

    get tokenHash()
    {
        return this._tokenHash;
    }

    set tokenHash(tokenHash)
    {
        this._tokenHash = tokenHash;
    }

    get userUuid()
    {
        return this._userUuid;
    }

    set userUuid(userUuid)
    {
        this._userUuid = userUuid;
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

    async getAgentAdminUser()
    {
        const adminUser = new AgentAdminUser(this._connectionUid);
        const found = await adminUser.search('"uuid" = $1', [this.userUuid]);
        if(!found)
        {
            return null;
        }
        await adminUser.next();
        return adminUser;
    }

}