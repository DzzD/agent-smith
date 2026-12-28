import assert from 'node:assert/strict';
import test from 'node:test';
import { DbManager } from '../src/app/db/DbManager.js';
import { AgentMemory } from '../src/app/db/models/AgentMemory.js';
import { DbQueryAgentMemories } from '../src/app/db/queries/DbQueryAgentMemories.js';

class FakeConnector
{
  constructor(rows)
  {
    this.rows = rows;
    this.index = -1;
    this.links = new Map();
    this.queries = [];
    this.closed = false;
  }

  linkTo(object, alias) { this.links.set(object, alias); }

  async query(sql, params)
  {
    this.queries.push({ sql, params });
    this.index = -1;
  }

  async next()
  {
    const row = this.rows[++this.index] ?? null;
    for (const [object, alias] of this.links) object.fromRow(row?.[alias] ?? null);
    return row;
  }

  getFieldValue(name) { return this.rows[this.index]?.[name] ?? null; }
  close() { this.closed = true; }
}

test('memory queries ignore embedding model aliases and expose semantic cosine similarity', () =>
{
  const hybrid = new DbQueryAgentMemories('default', { mode: 'hybrid', lightweight: true });
  assert.match(hybrid._query, /semantic_scores\.score AS pertinence/);
  assert.match(hybrid._query, /LEFT JOIN semantic_scores USING \(uuid\)/);
  assert.match(hybrid._query, /ranked\.pertinence/);
  assert.match(hybrid._query, /1\.0 \/ \(60 \+ semantic_ranked\.rank\).*AS score/s);
  assert.doesNotMatch(hybrid._query, /embedding_model\s*=/);
  assert.match(hybrid._query, /vector_dims\(description_embedding\) = vector_dims\(\$1::vector\)/);
  assert.match(hybrid._query, /FROM semantic_scores WHERE score >= \$3/);

  const semantic = new DbQueryAgentMemories('default', { mode: 'semantic', lightweight: true });
  assert.match(semantic._query, /ranked\.score AS pertinence/);
  assert.doesNotMatch(semantic._query, /embedding_model\s*=/);
  assert.match(semantic._query, /vector_dims\(description_embedding\) = vector_dims\(\$1::vector\)/);
  const lexical = new DbQueryAgentMemories('default', { mode: 'lexical', lightweight: true });
  assert.match(lexical._query, /NULL AS pertinence/);
});

test('AgentMemory propagates finite pertinence and omits it for lexical-only results', async (t) =>
{
  const connector = new FakeConnector([
    {
      memory_uuid: 'version-1', memory_version: 'version-1', score: 2 / 61, pertinence: 0.91,
      memory: { uuid: 'atlas', description: 'Atlas' },
    },
    {
      memory_uuid: 'version-2', memory_version: 'version-2', score: 1 / 61, pertinence: null,
      memory: { uuid: 'lexical', description: 'Lexical only' },
    },
  ]);
  t.mock.method(DbManager, 'getConnector', () => connector);

  const results = [];
  for await (const result of AgentMemory.searchMemories({
    agentUuid: 'agent', query: 'Atlas', embedding: [1, 0], embeddingModel: 'model',
    minimumScore: 0.45, limit: 5, mode: 'hybrid', lightweight: true, includeVersion: true,
  })) results.push(result);

  assert.deepEqual(results, [
    { memoryUid: 'atlas', description: 'Atlas', score: 2 / 61, pertinence: 0.91, version: 'version-1' },
    { memoryUid: 'lexical', description: 'Lexical only', score: 1 / 61, version: 'version-2' },
  ]);
  assert.equal(connector.queries.length, 1);
  assert.match(connector.queries[0].sql, /ranked\.pertinence/);
  assert.doesNotMatch(connector.queries[0].sql, /WHERE \"pertinence\"/);
  assert.deepEqual(connector.queries[0].params, ['[1,0]', 'agent', 0.45, 'Atlas']);
  assert.equal(connector.closed, true);
});

test('automatic recall can require the semantic minimum on final hybrid results', async (t) =>
{
  const connector = new FakeConnector([]);
  t.mock.method(DbManager, 'getConnector', () => connector);

  const results = [];
  for await (const result of AgentMemory.searchMemories({
    agentUuid: 'agent', query: 'Atlas', embedding: [1, 0], minimumScore: 0.45, limit: 5,
    mode: 'hybrid', lightweight: true, requireSemanticMinimum: true,
  })) results.push(result);

  assert.deepEqual(results, []);
  assert.equal(connector.queries.length, 1);
  assert.match(connector.queries[0].sql, /WHERE \"pertinence\" >= \$3 ORDER BY \"score\" DESC, \"memory_uuid\" LIMIT 5/);
  assert.deepEqual(connector.queries[0].params, ['[1,0]', 'agent', 0.45, 'Atlas']);
  assert.equal(connector.closed, true);
});

test('semantic search ignores embeddingModel and propagates its cosine score as pertinence', async (t) =>
{
  const connector = new FakeConnector([{
    memory_uuid: 'version-1', memory_version: 'version-1', score: 0.8, pertinence: 0.8,
    memory: { uuid: 'atlas', description: 'Atlas' },
  }]);
  t.mock.method(DbManager, 'getConnector', () => connector);

  const results = [];
  for await (const result of AgentMemory.searchMemories({
    agentUuid: 'agent', embedding: [1, 0], embeddingModel: 'new-alias',
    minimumScore: 0.45, limit: 5, mode: 'semantic', lightweight: true,
  })) results.push(result);

  assert.deepEqual(results, [{ memoryUid: 'atlas', description: 'Atlas', score: 0.8, pertinence: 0.8 }]);
  assert.deepEqual(connector.queries[0].params, ['[1,0]', 'agent', 0.45]);
  assert.match(connector.queries[0].sql, /\"score\" >= \$3/);
  assert.doesNotMatch(connector.queries[0].sql, /embedding_model\s*=/);
});
