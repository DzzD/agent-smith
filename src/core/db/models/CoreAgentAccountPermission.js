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

export class CoreAgentAccountPermission extends DbObject
{
    _agentAccountUuid;
    _permission;
    _createdAt;
    __agentAccountUuid;
    __permission;
    __createdAt;


    constructor(connectionUid = null)
    {
        super(connectionUid);

        this._databaseName = 'agent_smith';
        this._schema = 'public';
        this._tableName = 'agent_account_permission';

        this._fields =
        {
           agent_account_uuid:
                {
                    columnName: 'agent_account_uuid',
                    attributeName: '_agentAccountUuid',
                    isPrimaryKey: true,
                    dataType: 'uuid',
                    isNullable: false,
                    defaultValue: null,
                    foreignKey: 'public.agent_account.uuid'
                },
           permission:
                {
                    columnName: 'permission',
                    attributeName: '_permission',
                    isPrimaryKey: true,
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
                }
        };


        this._primaryKeys = ['agent_account_uuid', 'permission'];


        this._agentAccountUuid = null;
        this.__agentAccountUuid = null;

        this._permission = null;
        this.__permission = null;

        this._createdAt = null;
        this.__createdAt = null;
    }

    get agentAccountUuid()
    {
        return this._agentAccountUuid;
    }

    set agentAccountUuid(agentAccountUuid)
    {
        this._agentAccountUuid = agentAccountUuid;
    }

    get permission()
    {
        return this._permission;
    }

    set permission(permission)
    {
        this._permission = permission;
    }

    get createdAt()
    {
        return this._createdAt;
    }

    set createdAt(createdAt)
    {
        this._createdAt = createdAt;
    }

    async getAgentAccount()
    {
        const { AgentAccount } = await import('../../../app/db/models/AgentAccount.js');
        const account = new AgentAccount(this._connectionUid);
        const found = await account.search('"uuid" = $1', [this.agentAccountUuid]);

        if (!found)
        {
            return null;
        }

        await account.next();
        return account;
    }
}
