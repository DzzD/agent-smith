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

export class CoreAgentAccount extends DbObject
{
    _uuid;
    _agentUuid;
    _login;
    _tokenHash;
    _createdAt;
    _revokedAt;
    _fullName;
    __uuid;
    __agentUuid;
    __login;
    __tokenHash;
    __createdAt;
    __revokedAt;
    __fullName;


    constructor(connectionUid = null)
    {
        super(connectionUid);

        this._databaseName = 'agent_smith';
        this._schema = 'public';
        this._tableName = 'agent_account';

        this._fields =
        {
           uuid:
                {
                    columnName: 'uuid',
                    attributeName: '_uuid',
                    isPrimaryKey: true,
                    dataType: 'uuid',
                    isNullable: false,
                    defaultValue: 'gen_random_uuid()',
                    foreignKey: null
                },
           agent_uuid:
                {
                    columnName: 'agent_uuid',
                    attributeName: '_agentUuid',
                    isPrimaryKey: false,
                    dataType: 'uuid',
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: 'public.agent.uuid'
                },
           login:
                {
                    columnName: 'login',
                    attributeName: '_login',
                    isPrimaryKey: false,
                    dataType: 'text',
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: null
                },
           token_hash:
                {
                    columnName: 'token_hash',
                    attributeName: '_tokenHash',
                    isPrimaryKey: false,
                    dataType: 'text',
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: null
                },
           created_at:
                {
                    columnName: 'created_at',
                    attributeName: '_createdAt',
                    isPrimaryKey: false,
                    dataType: 'timestamp with time zone',
                    isNullable: false,
                    defaultValue: 'now()',
                    foreignKey: null
                },
           revoked_at:
                {
                    columnName: 'revoked_at',
                    attributeName: '_revokedAt',
                    isPrimaryKey: false,
                    dataType: 'timestamp with time zone',
                    isNullable: true,
                    defaultValue: null,
                    foreignKey: null
                },
           full_name:
                {
                    columnName: 'full_name',
                    attributeName: '_fullName',
                    isPrimaryKey: false,
                    dataType: 'text',
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: null
                }
        };


        this._primaryKeys = ['uuid'];


        this._uuid = null;
        this.__uuid = null;

        this._agentUuid = null;
        this.__agentUuid = null;

        this._login = null;
        this.__login = null;

        this._tokenHash = null;
        this.__tokenHash = null;

        this._createdAt = null;
        this.__createdAt = null;

        this._revokedAt = null;
        this.__revokedAt = null;

        this._fullName = null;
        this.__fullName = null;
    }

    get uuid()
    {
        return this._uuid;
    }

    set uuid(uuid)
    {
        this._uuid = uuid;
    }

    get agentUuid()
    {
        return this._agentUuid;
    }

    set agentUuid(agentUuid)
    {
        this._agentUuid = agentUuid;
    }

    get login()
    {
        return this._login;
    }

    set login(login)
    {
        this._login = login;
    }

    get tokenHash()
    {
        return this._tokenHash;
    }

    set tokenHash(tokenHash)
    {
        this._tokenHash = tokenHash;
    }

    get createdAt()
    {
        return this._createdAt;
    }

    set createdAt(createdAt)
    {
        this._createdAt = createdAt;
    }

    get revokedAt()
    {
        return this._revokedAt;
    }

    set revokedAt(revokedAt)
    {
        this._revokedAt = revokedAt;
    }

    get fullName()
    {
        return this._fullName;
    }

    set fullName(fullName)
    {
        this._fullName = fullName;
    }

    async getAgentAgent()
    {
        const agent = new AgentAgent(this._connectionUid);
        const found = await agent.search('"uuid" = $1', [this.agentUuid]);

        if (!found)
        {
            return null;
        }

        await agent.next();
        return agent;
    }

    async getAgentAccountPermissions()
    {
        const { AgentAccountPermission } = await import('../../../app/db/models/AgentAccountPermission.js');
        const permissions = new AgentAccountPermission(this._connectionUid);
        const found = await permissions.search('"agent_account_uuid" = $1', [this.uuid]);

        if (!found)
        {
            return null;
        }

        return permissions;
    }

    async getAgentStreamBrowserExtensionUsers()
    {
        const { AgentStreamBrowserExtensionUser } = await import('../../../app/db/models/AgentStreamBrowserExtensionUser.js');
        const streams = new AgentStreamBrowserExtensionUser(this._connectionUid);
        const found = await streams.search('"agent_account_uuid" = $1', [this.uuid]);

        if (!found)
        {
            return null;
        }

        return streams;
    }
}
