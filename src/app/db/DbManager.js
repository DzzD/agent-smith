/**
 * AppCoreJS Framework
 * APP LAYER
 * ONE-SHOT GENERATED FILE
 * INTENDED TO BE MODIFIED IN APPLICATION PROJECTS
 *
 * This file can be freely modified.
 * You may add your own rules, methods, or overrides here.
 *
 * If deleted, it can be generated again by re-running app-core.
 *
 * Copyright (c) 2026 Bruno Augier
 * Licensed under the MIT License
 */

import { CoreDbManager } from '../../core/db/CoreDbManager.js';
import { AgentSetting } from '../../AgentSetting.js';

export class DbManager extends CoreDbManager
{
	static getConnector(databaseName = null, connectionUid = 'default')
	{
		const name = this._databases.has(databaseName) ? databaseName : AgentSetting.configuredDatabaseName || databaseName;
		return super.getConnector(name, connectionUid);
	}
}
