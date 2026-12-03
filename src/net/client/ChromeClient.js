import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { AgentChromeUser } from '../../app/db/models/AgentChromeUser.js';
import { AgentEvent } from '../../app/db/models/AgentEvent.js';
import { AgentFile } from '../../app/db/models/AgentFile.js';
import { AgentStreamChromeUser } from '../../app/db/models/AgentStreamChromeUser.js';

export class ChromeClient
{
  static maxFileBytes = 10 * 1024 * 1024;
  static maxAttachmentBytes = 20 * 1024 * 1024;

  static #defaultHost = '127.0.0.1';
  static #defaultPort = 31749;
  static #requestRetentionMs = 30 * 60 * 1000;
  static #controlLeaseMs = 15_000;
  static #uuidV4 = '[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}';
  static #streamIdPattern = new RegExp(`^${ChromeClient.#uuidV4}$`);
  static #statusPathPattern = new RegExp(`^/requests/(${ChromeClient.#uuidV4})$`);
  static #resultPathPattern = new RegExp(`^/requests/(${ChromeClient.#uuidV4})/actions/(${ChromeClient.#uuidV4})$`);
  static #chatPathPattern = new RegExp(`^/requests/chats/(${ChromeClient.#uuidV4})$`);
  static #attachmentPathPattern = new RegExp(`^/requests/chats/(${ChromeClient.#uuidV4})/attachments/(${ChromeClient.#uuidV4})$`);
  static #inlineImages = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp']);
  static #browserUnavailable = 'The browser is unavailable. Enable browser control in the Chrome extension to continue.';

  #tokenHash;
  #host;
  #port;
  #users;
  #chats;
  #history;
  #attachment;
  #requests = new Map();
  #activeRequests = new Map();
  #deletingStreams = new Set();
  #browserControls = new Map();
  #server;
  #integration;

  constructor({ token, listenHost = ChromeClient.#defaultHost, listenPort = ChromeClient.#defaultPort, accounts } = {})
  {
    if (token && !/^[a-f0-9]{64}$/i.test(token))
    {
      throw new Error('SMITH_CHROME_TOKEN must be a 64-character hexadecimal token.');
    }
    if (!Number.isInteger(listenPort) || listenPort < 1 || listenPort > 65535)
    {
      throw new Error('SMITH_CHROME_PORT must be between 1 and 65535.');
    }
    this.#tokenHash = token ? this.#digest(`Bearer ${token}`) : null;
    this.#host = listenHost;
    this.#port = listenPort;
    this.#users = accounts ?? AgentChromeUser;
    this.#chats = accounts ?? AgentStreamChromeUser;
    this.#history = accounts ? accounts.history?.bind(accounts) : AgentEvent.chromeHistory.bind(AgentEvent);
    this.#attachment = accounts ? accounts.attachment?.bind(accounts) : AgentFile.chromeAttachment.bind(AgentFile);
  }

  async start(integration)
  {
    this.#integration = integration;
    this.#server = createServer((request, response) =>
    {
      this.#handle(request, response).catch((error) =>
      {
        console.error('[ChromeClient] Request failed:', error);
        if (!response.destroyed && !response.headersSent)
        {
          const missingChannel = error?.message === 'Unknown channel uid: chrome.';
          this.#json(response, missingChannel ? 503 : 500, {
            error: missingChannel
              ? 'Canal Chrome absent de la base Agent Smith. Lance npm run db:update dans agent-smith.'
              : 'Erreur interne d’Agent Smith. Consulte sa console.',
          });
        }
      });
    });
    this.#server.requestTimeout = 10_000;
    await new Promise((resolve, reject) =>
    {
      this.#server.once('error', reject);
      this.#server.listen(this.#port, this.#host, resolve);
    });
  }

  async stop()
  {
    if (this.#server?.listening)
    {
      await new Promise((resolve, reject) =>
      {
        this.#server.close((error) => error ? reject(error) : resolve());
      });
    }
  }

  #json(response, status, data)
  {
    response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.end(JSON.stringify(data));
  }

  #digest(value)
  {
    return createHash('sha256').update(value).digest();
  }

  async #readJson(request, maxBytes)
  {
    const chunks = [];
    let size = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false }))
    {
      size += chunk.length;
      if (size > maxBytes)
      {
        return { status: 413, error: 'Données trop volumineuses.' };
      }
      chunks.push(chunk);
    }
    try
    {
      return { data: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
    }
    catch
    {
      return { status: 400, error: 'JSON invalide.' };
    }
  }

  async #authenticate(request)
  {
    const origin = request.headers.origin;
    const login = request.headers['x-smith-login'];
    const authorization = request.headers.authorization ?? '';
    const token = /^Bearer ([a-f0-9]{64})$/i.exec(authorization)?.[1];
    let account;
    if (token && (!origin || /^chrome-extension:\/\/[a-p]{32}$/.test(origin) || /^moz-extension:\/\/[a-z0-9-]+$/i.test(origin)))
    {
      if (AgentChromeUser.isValidLogin(login))
      {
        account = await this.#users.authenticate(this.#integration.agentUid, login, AgentChromeUser.hashToken(token));
      }
      else if (login === undefined && this.#tokenHash
        && request.headers.host === `${ChromeClient.#defaultHost}:${this.#port}`
        && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress)
        && timingSafeEqual(this.#digest(authorization), this.#tokenHash))
      {
        account = { uuid: null, login: 'chrome-user', fullName: 'Utilisateur Chrome' };
      }
    }
    return account;
  }

  async #handle(request, response)
  {
    const account = await this.#authenticate(request);
    if (!account)
    {
      return this.#json(response, 403, { error: 'Accès refusé. Vérifie le login et le token.' });
    }

    const { method, url } = request;
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    if (method === 'GET' && pathname === '/requests')
    {
      return this.#json(response, 200, { agentName: this.#integration.agentName });
    }
    if (method === 'GET' && pathname === '/requests/activity')
    {
      return this.#handleActivity(response, account.uuid);
    }

    if (account.uuid && pathname === '/requests/chats' && (method === 'GET' || method === 'POST'))
    {
      return this.#handleChatList(request, response, account);
    }
    const attachmentPath = ChromeClient.#attachmentPathPattern.exec(pathname);
    if (method === 'GET' && attachmentPath)
    {
      return this.#handleAttachment(response, account, attachmentPath[1], attachmentPath[2]);
    }
    const chatPath = ChromeClient.#chatPathPattern.exec(pathname);
    if (account.uuid && chatPath && ['GET', 'POST', 'DELETE'].includes(method))
    {
      return this.#handleChat(request, response, account, chatPath[1], searchParams);
    }

    this.#pruneExpiredState();
    if (method === 'POST' && url === '/requests/browser-control')
    {
      return this.#handleBrowserControl(request, response, account);
    }

    const statusPath = ChromeClient.#statusPathPattern.exec(url);
    if (method === 'GET' && statusPath)
    {
      return this.#handleStatus(response, statusPath[1], account.uuid);
    }

    const resultPath = ChromeClient.#resultPathPattern.exec(url);
    if (method === 'POST' && resultPath)
    {
      return this.#handleActionResult(request, response, resultPath[1], resultPath[2], account.uuid);
    }

    if (method === 'POST' && url === '/requests')
    {
      return this.#handleMessage(request, response, account);
    }
    return this.#json(response, 404, { error: 'Route inconnue.' });
  }

  #handleActivity(response, accountUuid)
  {
    const active = [];
    for (const entry of this.#activeRequests.values())
    {
      if (entry.accountUuid !== accountUuid) continue;
      const label = entry.subtasks ? Array.from(entry.subtasks.values()).at(-1) : null;
      active.push({ streamId: entry.streamId, label: label ?? null });
    }
    return this.#json(response, 200, { active });
  }

  #handleStatus(response, requestId, accountUuid)
  {
    const entry = this.#requests.get(requestId);
    return entry && entry.accountUuid === accountUuid
      ? this.#json(response, 200, {
        done: entry.done,
        replies: entry.replies,
        error: entry.error,
        action: entry.action?.command,
      })
      : this.#json(response, 404, { error: 'Demande introuvable ou expirée.' });
  }

  async #handleChatList(request, response, account)
  {
    if (request.method === 'GET')
    {
      return this.#json(response, 200, await this.#chats.chats(account));
    }
    const streamId = randomUUID();
    if (!await this.#chats.createChat(account, streamId))
    {
      return this.#json(response, 503, { error: 'Impossible de créer le chat Chrome.' });
    }
    return this.#json(response, 201, { streamId });
  }

  async #handleAttachment(response, account, streamId, fileId)
  {
    const stream = account.uuid
      ? await this.#chats.owns(account, streamId)
      : !await this.#chats.hasOwner(this.#integration.agentUid, streamId)
        && await this.#integration.resolveStream(streamId, { create: false });
    const file = stream?.uuid && await this.#attachment(stream.uuid, fileId);
    if (!file) return this.#json(response, 404, { error: 'Pièce jointe introuvable.' });
    response.writeHead(200, {
      'Content-Type': ChromeClient.#inlineImages.has(file.mimeType) ? file.mimeType : 'application/octet-stream',
      'Content-Length': file.data.length,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    return response.end(file.data);
  }

  async #handleChat(request, response, account, streamId, searchParams)
  {
    if (request.method === 'DELETE')
    {
      if (!await this.#chats.owns(account, streamId))
      {
        return this.#json(response, 404, { error: 'Chat introuvable.' });
      }
      if (this.#activeRequests.has(streamId) || this.#deletingStreams.has(streamId))
      {
        return this.#json(response, 409, { error: 'Attends la fin de la demande en cours pour supprimer ce chat.' });
      }
      this.#deletingStreams.add(streamId);
      try
      {
        if (!await this.#chats.deleteChat(account, streamId))
        {
          return this.#json(response, 404, { error: 'Chat introuvable.' });
        }
        this.#setBrowserControl(streamId, null);
        for (const [id, entry] of this.#requests)
        {
          if (entry.streamId === streamId) this.#requests.delete(id);
        }
        return this.#json(response, 200, { deleted: true });
      }
      finally
      {
        this.#deletingStreams.delete(streamId);
      }
    }
    if (request.method === 'POST')
    {
      const payload = await this.#readJson(request, 1024);
      if (payload.error) return this.#json(response, payload.status, { error: payload.error });
      const title = typeof payload.data?.title === 'string' ? payload.data.title.trim() : '';
      if (!title || [...title].length > 80 || title.includes('\0'))
      {
        return this.#json(response, 400, { error: 'Le titre doit contenir entre 1 et 80 caractères.' });
      }
      const chat = await this.#chats.renameChat(account, streamId, title);
      if (!chat) return this.#json(response, 404, { error: 'Chat introuvable.' });
      return this.#json(response, 200, chat);
    }
    const before = searchParams.get('before');
    if (before !== null && (!/^\d{1,19}$/.test(before) || BigInt(before) > 9223372036854775807n))
    {
      return this.#json(response, 400, { error: 'Curseur d’historique invalide.' });
    }
    const stream = await this.#chats.owns(account, streamId);
    if (!stream) return this.#json(response, 404, { error: 'Chat introuvable.' });
    const { messages } = await this.#history(stream.uuid, before);
    return this.#json(response, 200, { messages, nextBefore: messages.length === 100 ? messages[0].sequence : null });
  }

  #pruneExpiredState()
  {
    for (const [id, entry] of this.#requests)
    {
      if (entry.done && Date.now() - entry.updatedAt > ChromeClient.#requestRetentionMs)
      {
        this.#requests.delete(id);
      }
    }
    for (const [streamId, control] of this.#browserControls)
    {
      if (control.expiresAt <= Date.now()) this.#setBrowserControl(streamId, null);
    }
  }

  async #handleBrowserControl(request, response, account)
  {
    const payload = await this.#readJson(request, 1024);
    if (payload.error) return this.#json(response, payload.status, { error: payload.error });
    const { streamId, controlId } = payload.data ?? {};
    if (typeof streamId !== 'string' || !ChromeClient.#streamIdPattern.test(streamId)
      || (controlId !== null && (typeof controlId !== 'string' || !ChromeClient.#streamIdPattern.test(controlId))))
    {
      return this.#json(response, 400, { error: 'Invalid browser control session.' });
    }
    if (!await this.#canUseStream(account, streamId))
    {
      return this.#json(response, 404, { error: 'Chat introuvable.' });
    }
    this.#setBrowserControl(streamId, controlId);
    return this.#json(response, 200, { enabled: controlId !== null });
  }

  async #handleMessage(request, response, account)
  {
    const payload = await this.#readJson(request, Math.ceil(ChromeClient.maxAttachmentBytes * 4 / 3) + 32_768);
    if (payload.error)
    {
      return this.#json(response, payload.status, { error: payload.error });
    }
    const { message, streamId, domEvent, attachments: uploads = [] } = payload.data ?? {};
    if (typeof streamId !== 'string' || !ChromeClient.#streamIdPattern.test(streamId))
    {
      return this.#json(response, 400, { error: 'Identifiant de stream Chrome invalide.' });
    }
    if (!Array.isArray(uploads) || uploads.length > 8 || (domEvent && uploads.length))
    {
      return this.#json(response, 400, { error: 'Un message peut contenir jusqu’à 8 pièces jointes.' });
    }
    if (typeof message !== 'string' || (!message.trim() && !uploads.length) || message.length > 8000)
    {
      return this.#json(response, 400, { error: 'Saisis entre 1 et 8 000 caractères.' });
    }
    const files = [];
    for (const upload of uploads)
    {
      if (typeof upload?.name !== 'string' || typeof upload.data !== 'string')
      {
        return this.#json(response, 400, { error: 'Pièce jointe invalide.' });
      }
      const data = Buffer.from(upload.data, 'base64');
      if (data.toString('base64') !== upload.data)
      {
        return this.#json(response, 400, { error: 'Pièce jointe invalide.' });
      }
      files.push({ name: upload.name, mimeType: upload.mimeType, data });
    }
    if (files.some(file => file.data.length > ChromeClient.maxFileBytes)
      || files.reduce((total, file) => total + file.data.length, 0) > ChromeClient.maxAttachmentBytes)
    {
      return this.#json(response, 413, { error: 'Limite de 10 Mio par fichier et 20 Mio par message.' });
    }
    if (!await this.#canUseStream(account, streamId))
    {
      return this.#json(response, 404, { error: 'Chat introuvable.' });
    }

    if (domEvent !== undefined)
    {
      const control = this.#browserControls.get(streamId);
      if (typeof domEvent?.watchId !== 'string' || !ChromeClient.#streamIdPattern.test(domEvent.watchId)
        || !control || control.id !== domEvent.controlId || control.expiresAt <= Date.now())
      {
        return this.#json(response, 403, { error: 'Le déclencheur DOM ne dispose plus du contrôle du navigateur.' });
      }
    }

    const active = this.#activeRequests.get(streamId);
    if (this.#deletingStreams.has(streamId) || (active && domEvent))
    {
      return this.#json(response, 409, { error: 'Une demande est déjà en cours pour ce profil Chrome.' });
    }

    const requestId = randomUUID();
    if (!active && this.#requests.size >= 100)
    {
      const completed = [...this.#requests].find(([, candidate]) => candidate.done);
      if (!completed) return this.#json(response, 429, { error: 'Trop de demandes en cours.' });
      this.#requests.delete(completed[0]);
    }
    const entry = active ?? { streamId, accountUuid: account.uuid, requestId, done: false, replies: [], updatedAt: Date.now(), receiving: 0 };
    if (!active)
    {
      this.#requests.set(requestId, entry);
      this.#activeRequests.set(streamId, entry);
    }
    entry.receiving++;
    try
    {
      const incoming = { streamId, requestId, message: message.trim(), account, domEvent, files };
      const { sequence, attachments } = await this.#integration.publishMessage(incoming);
      // Publication can overlap the end of the previous agent task.
      entry.finished = false;
      this.#integration.notifyInput(streamId);
      this.#json(response, 202, { requestId, activeRequestId: entry.requestId, sequence, attachments });
    }
    catch (error)
    {
      if (!active && !entry.started) entry.finished = true;
      throw error;
    }
    finally
    {
      entry.receiving--;
      if (entry.finished && !entry.receiving) this.#finishRequest(entry);
    }
  }

  startTask(streamId)
  {
    const entry = this.#activeRequests.get(streamId);
    if (entry) entry.started = true;
  }

  startSubTask(streamId, label, taskUid)
  {
    const entry = this.#activeRequests.get(streamId);
    if (entry)
    {
      entry.subtasks ??= new Map();
      const title = taskUid.startsWith('thinking-') ? 'Préparation de la réponse' : String(label ?? '').trim().slice(0, 250);
      if (title) entry.subtasks.set(taskUid, title);
    }
  }

  endSubTask(streamId, taskUid)
  {
    this.#activeRequests.get(streamId)?.subtasks?.delete(taskUid);
  }

  async #canUseStream(account, streamId)
  {
    if (account.uuid) return Boolean(await this.#chats.owns(account, streamId));
    await this.#integration.resolveStream(streamId);
    return !await this.#chats.hasOwner(this.#integration.agentUid, streamId);
  }

  #setBrowserControl(streamId, controlId)
  {
    const action = this.#activeRequests.get(streamId)?.action;
    if (action && action.command.controlId !== controlId)
    {
      action.finish(null, ChromeClient.#browserUnavailable);
    }
    if (controlId === null) this.#browserControls.delete(streamId);
    else this.#browserControls.set(streamId, { id: controlId, expiresAt: Date.now() + ChromeClient.#controlLeaseMs });
  }

  async runBrowserAction(streamId, type, params = {})
  {
    const entry = this.#activeRequests.get(streamId);
    const control = this.#browserControls.get(streamId);
    if (!entry || !control || control.expiresAt <= Date.now())
    {
      throw new Error(ChromeClient.#browserUnavailable);
    }
    if (entry.action)
    {
      throw new Error('A Chrome action is already running.');
    }

    try
    {
      return await new Promise((resolve, reject) =>
      {
        const requiresApproval = type === 'execute-javascript';
        const timeoutMs = requiresApproval ? 90_000 : 15_000;
        const timeoutError = requiresApproval ? 'The Chrome JavaScript request expired.' : ChromeClient.#browserUnavailable;
        const timer = setTimeout(() => reject(new Error(timeoutError)), timeoutMs);
        const command = { id: randomUUID(), controlId: control.id, type, params };
        if (requiresApproval) command.expiresAt = Date.now() + timeoutMs;
        entry.action = {
          command,
          finish: (result, error) =>
          {
            clearTimeout(timer);
            if (error) reject(new Error(error));
            else resolve(result);
          },
        };
      });
    }
    finally
    {
      entry.action = undefined;
    }
  }

  async #handleActionResult(request, response, requestId, actionId, accountUuid)
  {
    const entry = this.#requests.get(requestId);
    const action = entry?.action;
    if (!action || entry.accountUuid !== accountUuid || action.command.id !== actionId)
    {
      return this.#json(response, 404, { error: 'Action Chrome expirée.' });
    }
    const maxBytes = action.command.type === 'screenshot' ? Math.ceil(ChromeClient.maxFileBytes * 4 / 3) + 1024 : 64 * 1024;
    const payload = await this.#readJson(request, maxBytes);
    if (payload.error)
    {
      action.finish(null, payload.error);
      return this.#json(response, payload.status, { error: payload.error });
    }
    const control = this.#browserControls.get(entry.streamId);
    if (entry.action !== action || control?.id !== action.command.controlId || control.expiresAt <= Date.now())
    {
      return this.#json(response, 404, { error: 'Action Chrome expirée.' });
    }
    const error = typeof payload.data?.error === 'string' ? payload.data.error.slice(0, 500) : null;
    action.finish(payload.data?.result, error);
    return this.#json(response, 200, { accepted: true });
  }

  async sendReply(streamId, publishReply)
  {
    const entry = this.#activeRequests.get(streamId);
    if (!entry || entry.done)
    {
      throw new Error('Chrome request is unavailable.');
    }
    if (entry.replies.length >= 50)
    {
      throw new Error('Chrome reply limit reached.');
    }
    entry.replies.push(await publishReply(entry.requestId));
    entry.updatedAt = Date.now();
  }

  #finishRequest(entry)
  {
    entry.action?.finish(null, ChromeClient.#browserUnavailable);
    entry.subtasks?.clear();
    entry.done = true;
    entry.updatedAt = Date.now();
    this.#activeRequests.delete(entry.streamId);
    this.#integration.finishStream(entry.streamId);
  }

  endTask(streamId, { failed = false, hasPendingInput = false } = {})
  {
    const entry = this.#activeRequests.get(streamId);
    if (entry)
    {
      entry.subtasks?.clear();
      entry.finished = !hasPendingInput;
      if (failed && !hasPendingInput)
      {
        entry.error = 'Une erreur a interrompu Agent Smith. Consulte sa console.';
      }
      if (entry.finished && !entry.receiving) this.#finishRequest(entry);
    }
  }
}
