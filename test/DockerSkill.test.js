import assert from 'node:assert/strict';
import test from 'node:test';
import { DockerSkill } from '../src/skills/ext/DockerSkill.js';

const unavailable = () => new Error('Docker workspace not available.');
const args = { clientId: 'docker-1', command: 'printf test' };

function createSkill({ execute, lists = [], delay, sleep } = {})
{
  const calls = { execute: [], list: 0, sleeps: [] };
  const dockerService = {
    execute: async (...params) =>
    {
      calls.execute.push(params);
      if (execute) return await execute(...params);
      return { stdout: 'ok', stderr: '', exitCode: 0 };
    },
    list: async () =>
    {
      const index = calls.list++;
      const result = typeof lists === 'function' ? lists[index] : lists[index];
      if (result instanceof Error) throw result;
      return result ?? [];
    },
  };
  const wait = sleep ?? (async (delayMs) => { calls.sleeps.push(delayMs); });
  const skill = new DockerSkill({ dockerService, ...(delay !== undefined ? { reconnectDelayMs: delay } : {}), sleep: wait });
  return { skill, calls };
}

test('docker_execute returns a successful command result without probing', async () =>
{
  const { skill, calls } = createSkill();
  assert.deepEqual(await skill.docker_execute(args), { stdout: 'ok', stderr: '', exitCode: 0 });
  assert.deepEqual(calls.execute, [['docker-1', 'printf test']]);
  assert.equal(calls.list, 0);
  assert.deepEqual(calls.sleeps, []);
});

test('docker_execute returns control after the single reconnection attempt without rerunning the command', async () =>
{
  const { skill, calls } = createSkill({
    execute: async () => { throw unavailable(); },
    lists: [[{ id: 'docker-1' }]],
  });
  await assert.rejects(skill.docker_execute(args), /reconnected after an interruption.*not executed/);
  assert.deepEqual(calls.sleeps, [15000]);
  assert.equal(calls.list, 1);
  assert.equal(calls.execute.length, 1);
});

test('docker_execute reports the command as not executed after one 15-second reconnection delay', async () =>
{
  const { skill, calls } = createSkill({ execute: async () => { throw unavailable(); } });
  await assert.rejects(skill.docker_execute(args), /unavailable after 15 seconds.*not executed/);
  assert.deepEqual(calls.sleeps, [15000]);
  assert.equal(calls.list, 1);
  assert.equal(calls.execute.length, 1);
});

test('docker_execute treats probe failures as unavailable and preserves cancellation', async () =>
{
  const { skill, calls } = createSkill({
    execute: async () => { throw unavailable(); },
    lists: [new Error('probe failed')],
  });
  await assert.rejects(skill.docker_execute(args), /unavailable after 15 seconds.*not executed/);
  assert.deepEqual(calls.sleeps, [15000]);
  assert.equal(calls.list, 1);
  assert.equal(calls.execute.length, 1);

  const controller = new AbortController();
  const reason = new Error('cancelled');
  const pending = createSkill({
    execute: async () => { throw unavailable(); },
    sleep: async (delayMs, signal) =>
    {
      calls.sleeps.push(delayMs);
      controller.abort(reason);
      signal.throwIfAborted();
    },
  });
  await assert.rejects(pending.skill.docker_execute(args, { signal: controller.signal }), (error) => error === reason);
  assert.equal(pending.calls.list, 0);
  assert.equal(pending.calls.execute.length, 1);
});

test('docker_execute does not wait or probe for other execution errors', async () =>
{
  const error = new Error('Docker workspace already has a pending operation.');
  const { skill, calls } = createSkill({ execute: async () => { throw error; } });
  await assert.rejects(skill.docker_execute(args), (received) => received === error);
  assert.equal(calls.list, 0);
  assert.deepEqual(calls.sleeps, []);
  assert.equal(calls.execute.length, 1);
});

test('docker_list keeps its existing result contract', async () =>
{
  const dockers = [{ id: 'docker-1', name: 'workspace', directory: '/workspace' }];
  const { skill } = createSkill({ lists: [dockers] });
  assert.deepEqual(await skill.docker_list(), { dockers });
});

test('docker_execute prompt keeps source traversal targeted and requires rg', () =>
{
  const { skill } = createSkill();
  const tool = skill.tools.find(({ name }) => name === 'docker_execute');
  assert.match(tool.description, /Avoid scanning \.git, node_modules, dependency, build, generated, or other non-source directories/);
  assert.match(tool.description, /use rg instead of grep/);
  assert.match(tool.description, /Check command -v rg first/);
  assert.match(tool.description, /install ripgrep/);
  assert.match(tool.description, /verify rg --version/);
  assert.match(tool.description, /Do not silently fall back to grep/);
  assert.match(tool.description, /Use explicit paths and glob exclusions/);
  assert.match(tool.description, /Do not traverse the whole workspace when a targeted search is sufficient/);
  assert.match(tool.description, /waits 15 seconds for one reconnection attempt/);
  assert.match(tool.description, /Never automatically retries the command/);
});
