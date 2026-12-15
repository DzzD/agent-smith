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

import { CoreDbObject } from '../../core/db/CoreDbObject.js';
import { randomUUID } from 'node:crypto';
import { DbManager } from './DbManager.js';

export class DbObject extends CoreDbObject
{
	async executeStatement(sql, params, connection = null)
	{
		const connector = connection ?? DbManager.getConnector(this._databaseName, randomUUID());
		try
		{
			await connector.query(sql, params);
			const rows = [];
			for (let row; (row = await connector.next());) rows.push(row);
			return rows;
		}
		finally
		{
			if (!connection) connector.close();
		}
	}
}
