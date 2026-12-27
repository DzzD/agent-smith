import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { AgentEventManager } from '../src/AgentEventManager.js';
import { DbQueryAgentEmailEvents } from '../src/app/db/queries/DbQueryAgentEmailEvents.js';
import { EmailInput } from '../src/inputs/EmailInput.js';
import { EmailClient } from '../src/net/client/EmailClient.js';
import { EmailSkill } from '../src/skills/ext/EmailSkill.js';

const settings = { address: 'smith@example.test', imapHost: 'imap.example.test', smtpHost: 'smtp.example.test',
  username: 'smith', password: 'password' };
const sender = 'alice@example.test';

test('Email settings are refreshed, and the whitelist also supplies the channel users', async () =>
{
  const configuration = { ...settings };
  const client = new EmailClient({ settings: configuration });
  const input = new EmailInput({ emailClient: client });
  assert.equal(client.isAllowed(sender, await client.refreshSettings()), true);
  assert.deepEqual(await input.getStreamUsers(), []);

  configuration.whitelist = [{ fullname: 'Alice Example', email: sender.toUpperCase() }];
  assert.equal(client.isAllowed(sender, await client.refreshSettings()), true);
  assert.equal(client.isAllowed('bob@example.test', await client.refreshSettings()), false);
  assert.deepEqual(await input.getStreamUsers(), [{ userId: sender, name: 'Alice Example' }]);

  configuration.whitelist = [];
  assert.equal(client.isAllowed(sender, await client.refreshSettings()), false);
});

test('Email whitelist tool reads current names and addresses without a configured mailbox', async () =>
{
  let whitelist;
  const configuration = { get whitelist() { return Promise.resolve(whitelist); } };
  const emailInput = new EmailInput({ emailClient: new EmailClient({ settings: configuration }) });
  const skill = new EmailSkill({ emailInput, settings: configuration });
  assert.ok(skill.getTools().some(tool => tool.name === 'email_get_whitelist'));
  assert.deepEqual(await skill.execute('email_get_whitelist', {}), { whitelist: [], allSendersAllowed: true });

  const contact = { fullname: 'Alice Example', email: sender };
  whitelist = [{ ...contact, extra: 'not part of the contact' }];
  assert.deepEqual(await skill.execute('email_get_whitelist', {}), { whitelist: [contact], allSendersAllowed: false });

  whitelist = [];
  assert.deepEqual(await skill.execute('email_get_whitelist', {}), { whitelist: [], allSendersAllowed: false });
});

test('Email lists IMAP summaries by whitelist and loads the selected message and its attachment', async context =>
{
  const client = new EmailClient({ settings: { ...settings, whitelist: [{ fullname: 'Alice Example', email: sender }] } });
  const config = await client.refreshSettings();
  const source = Buffer.from([
    `From: Alice <${sender}>`, `To: ${settings.address}`, 'Message-ID: <mail@example.test>', 'Subject: Test',
    'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="test-boundary"', '',
    '--test-boundary', 'Content-Type: text/html; charset=utf-8', '', '<p>Hello from <strong>Alice</strong></p>',
    '--test-boundary', 'Content-Type: text/plain; name="report.txt"', 'Content-Disposition: attachment; filename="report.txt"',
    'Content-Transfer-Encoding: base64', '', Buffer.from('A report').toString('base64'), '--test-boundary--', '',
  ].join('\r\n'));
  const inbox = {
    mailbox: { uidValidity: 15n },
    search: context.mock.fn(async () => [11, 12]),
    fetchAll: async () => [
      { uid: 12, envelope: { from: [{ address: 'other@example.test' }] } },
      { uid: 11, envelope: { from: [{ address: sender }], subject: 'Test', messageId: '<mail@example.test>' },
        bodyStructure: { type: 'text/plain', disposition: 'attachment', dispositionParameters: { filename: 'report.txt' } } },
    ],
    fetchOne: context.mock.fn(async () => ({ uid: 11, source, internalDate: new Date('2026-12-16T12:00:00Z') })),
  };
  context.mock.method(client, '_withInbox', async (config, callback) => await callback(inbox));
  const [found] = await client.search(config, { subject: 'Test', hasAttachments: true }, 1);
  assert.equal(found.fromName, 'Alice Example');
  assert.equal(found.attachments[0].fileName, 'report.txt');
  assert.deepEqual(inbox.search.mock.calls[0].arguments, [{ subject: 'Test' }, { uid: true }]);
  assert.equal(inbox.fetchOne.mock.callCount(), 0);

  const message = await client.get(config, found.mailRef);
  assert.equal(message.messageId, found.messageId);
  assert.match(message.text, /Hello from Alice/i);
  assert.match(message.html, /<p>Hello from <strong>Alice<\/strong><\/p>/);
  assert.equal(message.attachments[0].content.toString(), 'A report');
  assert.equal(inbox.fetchOne.mock.calls[0].arguments[0], '11');
  const input = new EmailInput({ emailClient: client });
  context.mock.method(input, 'storeAttachments', async () => []);
  const skill = new EmailSkill({ emailInput: input, settings: client.settings });
  const result = await skill.execute('email_get', { mailRef: found.mailRef });
  assert.equal(result.text, message.text);
  assert.equal(result.html, message.html);
  inbox.mailbox.uidValidity = 16n;
  await assert.rejects(client.get(config, found.mailRef), /reference has expired/);
});

test('Email tools stay loaded during connection failures and polling retries with updated settings', async context =>
{
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const warn = context.mock.method(console, 'warn', () => {});
  const configuration = { ...settings };
  const client = new EmailClient({ settings: configuration });
  const verify = context.mock.method(client, 'verifySmtp', async config =>
  {
    if (config.password === settings.password) throw new Error('SMTP authentication failed');
  });
  const receive = context.mock.method(client, 'receive', async config =>
  {
    if (config.password === 'updated') throw new Error('IMAP connection failed');
    return null;
  });
  const input = new EmailInput({ emailClient: client });
  const skill = new EmailSkill({ emailInput: input, settings: configuration });
  try
  {
    await input.start();
    await setImmediate();
    assert.equal(input.isAvailable(), false);
    assert.equal(skill.isLoaded(), true);
    assert.equal(verify.mock.callCount(), 1);
    assert.match(warn.mock.calls[0].arguments[0], /SMTP verification/);
    configuration.password = 'updated';
    context.mock.timers.tick(9999);
    assert.equal(verify.mock.callCount(), 1);
    context.mock.timers.tick(1);
    await setImmediate();
    assert.equal(verify.mock.callCount(), 2);
    assert.equal(receive.mock.callCount(), 1);
    assert.equal(input.isAvailable(), false);
    assert.equal(skill.isLoaded(), true);
    assert.match(warn.mock.calls[1].arguments[0], /IMAP receive/);
    configuration.password = 'working';
    context.mock.timers.tick(10_000);
    await setImmediate();
    assert.equal(input.isAvailable(), true);
  }
  finally
  {
    await input.stop();
  }
  context.mock.timers.tick(10_000);
  assert.equal(verify.mock.callCount(), 3);
});

test('Incoming Email keeps the known stream, stores attachments, and ignores replays', async context =>
{
  const client = new EmailClient({ settings });
  const input = new EmailInput({ emailClient: client });
  const tempFileManager = { temp_file_create: context.mock.fn(async () => {}), appendBuffer: context.mock.fn(async () => {}) };
  input.agent = { eventManager: { agentUuid: 'agent' }, onInput: context.mock.fn(), skills: new Map([['TempFileManagerSkill', tempFileManager]]) };
  const config = await client.refreshSettings();
  const byRef = context.mock.method(DbQueryAgentEmailEvents, 'findStreamByMailRef', async () => null);
  context.mock.method(DbQueryAgentEmailEvents, 'findStreamId', async (...args) =>
  {
    assert.deepEqual(args, ['agent', config.mailboxId, ['<parent@example.test>', '<recent@example.test>', '<root@example.test>']]);
    return 'thread';
  });
  const push = context.mock.method(input, 'pushEvent', async event => event);
  const message = { mailboxId: config.mailboxId, mailRef: 'imap-ref', from: sender, messageId: '<new@example.test>',
    inReplyTo: '<parent@example.test>', references: ['<root@example.test>', '<recent@example.test>', '<parent@example.test>'],
    subject: 'Subject', text: 'Message', attachments: [{ filename: 'report.txt', contentType: 'text/plain', content: Buffer.from('report') }] };
  await input.handleMessage(message, config);
  const [event] = push.mock.calls[0].arguments;
  assert.equal(event.streamId, 'thread');
  assert.equal(event.metadata.email.messageId, '<new@example.test>');  assert.equal(event.metadata.email.subject, 'Subject');
  assert.equal(await input.getStreamTopic('thread'), 'Subject');  assert.equal(event.attachments[0].name, 'report.txt');
  assert.equal(tempFileManager.appendBuffer.mock.calls[0].arguments[0].data.toString(), 'report');
  assert.deepEqual(input.agent.onInput.mock.calls[0].arguments[0], { agentInput: input, streamId: 'thread' });
  assert.match(new AgentEventManager({}).buildEventsPrompt([event])[0].content, /mailRef="imap-ref"/);

  byRef.mock.mockImplementation(async () => 'thread');
  await input.handleMessage(message, config);
  assert.equal(push.mock.callCount(), 1);
});

test('Email search is a tool result and replies record the sent Message-ID on the parent stream', async context =>
{
  const client = new EmailClient({ settings });
  const input = new EmailInput({ emailClient: client });
  const skill = new EmailSkill({ emailInput: input, settings });
  skill.agent = { name: 'Smith', skills: new Map() };
  const search = context.mock.method(client, 'search', async () => [{ mailRef: 'imap-ref' }]);
  const push = context.mock.method(input, 'pushEvent', async event => event);
  assert.deepEqual(await skill.execute('email_search', { criteria: { subject: 'Hello' }, limit: 2 }), { messages: [{ mailRef: 'imap-ref' }] });
  assert.deepEqual(search.mock.calls[0].arguments.slice(1), [{ subject: 'Hello' }, 2]);
  assert.equal(push.mock.callCount(), 0);

  const parent = { from: sender, messageId: '<parent@example.test>', subject: 'Hello', to: [settings.address], cc: ['bob@example.test'] };
  context.mock.method(client, 'get', async () => parent);
  context.mock.method(input, 'findMessageStream', async () => 'thread');
  const send = context.mock.method(client, 'send', async () => ({ messageId: '<sent@example.test>', accepted: [sender], rejected: [] }));
  const args = { text: 'Reply', html: '<p><strong>Reply</strong></p>', replyToMailRef: 'imap-ref', replyAll: true };
  const result = await skill.execute('email_send', args, { agentInput: input, streamId: 'thread' });
  assert.equal(result.streamId, 'thread');
  const expected = { to: [sender], cc: parent.cc, subject: 'Re: Hello', text: 'Reply', html: args.html, parent, attachments: [] };
  assert.deepEqual(send.mock.calls[0].arguments[1], expected);
  const [event] = push.mock.calls[0].arguments;
  assert.equal(event.metadata.email.messageId, '<sent@example.test>');
  assert.equal(event.parentMessageId, '<parent@example.test>');
});