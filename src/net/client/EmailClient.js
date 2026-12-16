import { ImapFlow } from 'imapflow';
import { htmlToText } from 'html-to-text';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';

const mailbox = 'INBOX';
const batchSize = 25;
const connectionTimeout = 15_000;

function structureAttachments(part)
{
  if (!part) return [];
  const { disposition, dispositionParameters, parameters, type: mimeType, size, childNodes } = part;
  const fileName = dispositionParameters?.filename ?? parameters?.name;
  if (disposition === 'attachment' || fileName) return [{ fileName: fileName || 'attachment', mimeType, size }];
  return (childNodes ?? []).flatMap(structureAttachments);
}

export class EmailClient
{
  #verifiedSmtp;

  constructor({ settings })
  {
    this.settings = settings;
  }

  async refreshSettings(settings = this.settings)
  {
    const { address, imapHost, imapPort, smtpHost, smtpPort, username, password, whitelist } = await settings;
    if (!address || !imapHost || !smtpHost || !username || !password)
    {
      return null;
    }

    if (whitelist != null && (!Array.isArray(whitelist) || whitelist.some(contact =>
      typeof contact?.fullname !== 'string' || typeof contact?.email !== 'string' || !contact.email.trim())))
    {
      throw new Error('Email whitelist must be an array of { fullname, email } contacts.');
    }

    const contacts = whitelist == null ? null : new Map(whitelist.map(({ email, fullname }) => [email.trim().toLowerCase(), fullname]));
    const mailboxId = JSON.stringify([imapHost.toLowerCase(), username, address.toLowerCase()]);
    return { address, imapHost, imapPort: imapPort ?? 993, smtpHost, smtpPort: smtpPort ?? 465, username, password, contacts, mailboxId };
  }

  isAllowed(address, config)
  {
    return Boolean(address) && (config.contacts === null || config.contacts.has(address.toLowerCase()));
  }

  async _withInbox(config, operation)
  {
    const client = new ImapFlow({ host: config.imapHost, port: config.imapPort, secure: config.imapPort === 993, doSTARTTLS: config.imapPort !== 993,
      auth: { user: config.username, pass: config.password }, logger: false, disableAutoIdle: true,
      connectionTimeout, greetingTimeout: connectionTimeout, socketTimeout: 30_000 });
    client.on('error', () => client.close());
    try
    {
      await client.connect();
      const lock = await client.getMailboxLock(mailbox, { readOnly: true });
      try { return await operation(client); }
      finally { lock.release(); }
    }
    finally
    {
      client.close();
    }
  }

  #reference(config, client, uid)
  {
    return Buffer.from(JSON.stringify([config.mailboxId, String(client.mailbox.uidValidity), uid])).toString('base64url');
  }

  async #readMessage(config, client, message)
  {
    const parsed = await simpleParser(message.source, { skipHtmlToText: true, skipTextToHtml: true, skipImageLinks: true });
    const sender = parsed.from?.value.length === 1 ? parsed.from.value[0] : null;
    const html = parsed.html || null;
    return {
      mailboxId: config.mailboxId,
      mailRef: this.#reference(config, client, message.uid),
      messageId: parsed.messageId ?? null,
      inReplyTo: parsed.inReplyTo ?? null,
      references: Array.isArray(parsed.references) ? parsed.references : (parsed.references ?? '').split(/\s+/).filter(Boolean),
      from: sender?.address ?? null,
      fromName: sender?.name || null,
      to: parsed.to?.value?.map(({ address }) => address).filter(Boolean) ?? [],
      cc: parsed.cc?.value?.map(({ address }) => address).filter(Boolean) ?? [],
      subject: parsed.subject ?? '',
      timestamp: (parsed.date ?? message.internalDate).toISOString(),
      text: parsed.text ?? (html ? htmlToText(html, { limits: { maxDepth: 100 } }) : ''),
      html,
      autoSubmitted: parsed.headers.get('auto-submitted') ?? null,
      attachments: parsed.attachments,
    };
  }

  async receive(config, cursor, onMessage)
  {
    return await this._withInbox(config, async client =>
    {
      const uidValidity = String(client.mailbox.uidValidity);
      const newestUid = Number(client.mailbox.uidNext) - 1;
      const lastUid = cursor?.mailboxId === config.mailboxId && cursor.uidValidity === uidValidity ? cursor.lastUid : null;
      const search = lastUid === null ? { seen: false } : { uid: `${lastUid + 1}:*` };
      const uids = (await client.search(search, { uid: true }) || []).filter(uid => uid > (lastUid ?? 0)).sort((left, right) => left - right);
      let processedUid = lastUid ?? 0;

      for (const uid of uids.slice(0, batchSize))
      {
        const message = await client.fetchOne(String(uid), { source: true, internalDate: true }, { uid: true });
        if (message) await onMessage(await this.#readMessage(config, client, message), config);
        processedUid = uid;
      }

      return { mailboxId: config.mailboxId, uidValidity, lastUid: processedUid || newestUid };
    });
  }

  async search(config, criteria, limit)
  {
    const { from, to, subject, body, since, before, hasAttachments } = criteria;
    const query = { ...(from && { from }), ...(to && { to }), ...(subject && { subject }), ...(body && { body }),
      ...(since && { since: new Date(since) }), ...(before && { before: new Date(before) }) };
    if (!Object.keys(query).length) query.all = true;

    return await this._withInbox(config, async client =>
    {
      const uids = (await client.search(query, { uid: true }) || []).sort((left, right) => right - left);
      const messages = [];
      for (let offset = 0; offset < uids.length && messages.length < limit; offset += batchSize)
      {
        const batch = await client.fetchAll(uids.slice(offset, offset + batchSize), { envelope: true, bodyStructure: true }, { uid: true });
        for (const { uid, envelope, bodyStructure } of batch.sort((left, right) => right.uid - left.uid))
        {
          if (envelope?.from?.length !== 1 || !this.isAllowed(envelope.from[0].address, config)) continue;
          const attachments = structureAttachments(bodyStructure);
          if (hasAttachments !== undefined && hasAttachments !== Boolean(attachments.length)) continue;
          const sender = envelope.from[0];
          messages.push({ mailRef: this.#reference(config, client, uid), messageId: envelope.messageId ?? null, from: sender.address,
            fromName: config.contacts?.get(sender.address.toLowerCase()) ?? sender.name, subject: envelope.subject ?? '',
            timestamp: envelope.date?.toISOString() ?? null, attachments });
          if (messages.length === limit) break;
        }
      }

      return messages;
    });
  }

  async get(config, mailRef)
  {
    let reference;
    try { reference = JSON.parse(Buffer.from(mailRef, 'base64url').toString('utf8')); }
    catch { throw new Error('Invalid email reference.'); }
    if (!Array.isArray(reference) || reference.length !== 3 || reference[0] !== config.mailboxId
      || !Number.isSafeInteger(reference[2]) || reference[2] < 1)
    {
      throw new Error('Invalid email reference for this mailbox.');
    }

    return await this._withInbox(config, async client =>
    {
      const [, uidValidity, uid] = reference;
      if (uidValidity !== String(client.mailbox.uidValidity)) throw new Error('Email reference has expired.');
      const result = await client.fetchOne(String(uid), { source: true, internalDate: true }, { uid: true });
      if (!result) throw new Error('Email not found.');
      const message = await this.#readMessage(config, client, result);
      if (!this.isAllowed(message.from, config)) throw new Error('Email not found.');
      return message;
    });
  }

  #smtpTransport(config)
  {
    return nodemailer.createTransport({ host: config.smtpHost, port: config.smtpPort, secure: config.smtpPort === 465,
      requireTLS: true, auth: { user: config.username, pass: config.password }, disableFileAccess: true, disableUrlAccess: true,
      connectionTimeout, greetingTimeout: connectionTimeout, socketTimeout: 30_000 });
  }

  async verifySmtp(config)
  {
    const signature = JSON.stringify([config.smtpHost, config.smtpPort, config.username, config.password]);
    if (this.#verifiedSmtp === signature) return;

    this.#verifiedSmtp = undefined;
    const transport = this.#smtpTransport(config);
    try
    {
      await transport.verify();
      this.#verifiedSmtp = signature;
    }
    finally
    {
      transport.close();
    }
  }

  async send(config, { to, cc, subject, text, html, parent, attachments })
  {
    const transport = this.#smtpTransport(config);
    try
    {
      return await transport.sendMail({ from: { address: config.address, name: '' }, to, cc, subject, text, html, attachments,
        ...(parent?.messageId && { inReplyTo: parent.messageId, references: [...new Set([...parent.references, parent.messageId])] }),
        ...(parent && { headers: { 'Auto-Submitted': 'auto-replied' } }) });
    }
    catch (error)
    {
      this.#verifiedSmtp = undefined;
      throw error;
    }
    finally
    {
      transport.close();
    }
  }
}