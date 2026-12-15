import { DbObject } from '../DbObject.js';

export class AgentConfigSetting extends DbObject
{
  constructor(connectionUid = null)
  {
    super(connectionUid);
    this._databaseName = 'agent_smith';
    this._schema = 'public';
    this._tableName = 'config_setting';
    this._primaryKeys = ['key'];
    this._fields = {
      key: { columnName: 'key', attributeName: '_key', isPrimaryKey: true },
      description: { columnName: 'description', attributeName: '_description' },
      group_key: { columnName: 'group_key', attributeName: '_groupKey' },
      sort_order: { columnName: 'sort_order', attributeName: '_sortOrder' },
    };
  }

  get key()
  {
    return this._key;
  }

  get description()
  {
    return this._description;
  }

  get groupKey()
  {
    return this._groupKey;
  }

  get sortOrder()
  {
    return this._sortOrder;
  }
}
