import { randomUUID } from 'node:crypto';
import { AgentEvent } from '../../app/db/models/AgentEvent.js';
import { AgentFile } from '../../app/db/models/AgentFile.js';
import { AgentStreamBrowserExtensionUser } from '../../app/db/models/AgentStreamBrowserExtensionUser.js';

export class BrowserExtensionClient
{
  static maxFileBytes = 10 * 1024 * 1024;
  static maxAttachmentBytes = 20 * 1024 * 1024;

  static #requestRetentionMs = 30 * 60 * 1000;
  static #controlLeaseMs = 15_000;
  static #remoteLeaseMs = 60_000;
  static #uuidV4 = '[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}';
  static #streamIdPattern = new RegExp(`^${BrowserExtensionClient.#uuidV4}$`);
  static #statusPathPattern = new RegExp(`^/requests/(${BrowserExtensionClient.#uuidV4})$`);
  static #resultPathPattern = new RegExp(`^/requests/(${BrowserExtensionClient.#uuidV4})/actions/(${BrowserExtensionClient.#uuidV4})$`);
  static #sessionPathPattern = new RegExp(`^/requests/browser-sessions/(${BrowserExtensionClient.#uuidV4})$`);
  static #chatPathPattern = new RegExp(`^/requests/chats/(${BrowserExtensionClient.#uuidV4})$`);
  static #attachmentPathPattern = new RegExp(`^/requests/chats/(${BrowserExtensionClient.#uuidV4})/attachments/(${BrowserExtensionClient.#uuidV4})$`);
  static #inlineImages = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp']);
  static #browserUnavailable = 'The browser is unavailable. Enable browser control in the browser extension to continue.';

  #chats;
  #history;
  #attachment;
  #requests = new Map();
  #activeRequests = new Map();
  #chatSubscriptions = new Map();
  #deletingStreams = new Set();
  #browserControls = new Map();
  #browserSessions = new Map();
  #integration;
  #stopping = false;

  constructor({ accounts } = {})
  {
    this.#chats = accounts ?? AgentStreamBrowserExtensionUser;
    this.#history = accounts ? accounts.history?.bind(accounts) : AgentEvent.browserExtensionHistory.bind(AgentEvent);
    this.#attachment = accounts ? accounts.attachment?.bind(accounts) : AgentFile.browserExtensionAttachment.bind(AgentFile);
  }

  start(integration)
  {
    this.#integration = integration;
    this.#stopping = false;
  }

  stop()
  {
    this.#stopping = true;
    for (const streamId of this.#browserControls.keys()) this.#setBrowserControl(streamId, null);
    for (const browserId of this.#browserSessions.keys()) this.#closeBrowserSession(browserId);
    for (const subscribers of this.#chatSubscriptions.values())
    {
      for (const response of subscribers) response.end();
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

  async handle(request, response, account)
  {
    const { method, url } = request;
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    if (method === 'GET' && pathname === '/requests')
    {
      const { getAgentName, agentName } = this.#integration;
      return this.#json(response, 200, { agentName: getAgentName ? await getAgentName() : agentName });
    }
    if (method === 'GET' && pathname === '/requests/activity')
    {
      return this.#handleActivity(response, account.uuid);
    }

    if (pathname === '/requests/chats' && (method === 'GET' || method === 'POST'))
    {
      return this.#handleChatList(request, response, account);
    }
    const attachmentPath = BrowserExtensionClient.#attachmentPathPattern.exec(pathname);
    if (method === 'GET' && attachmentPath)
    {
      return this.#handleAttachment(response, account, attachmentPath[1], attachmentPath[2]);
    }
    if (method === 'GET' && pathname.endsWith('/events'))
    {
      const subscriptionPath = BrowserExtensionClient.#chatPathPattern.exec(pathname.slice(0, -'/events'.length));
      if (subscriptionPath)
      {
        return this.#subscribeToChat(response, account, subscriptionPath[1]);
      }
    }
    const chatPath = BrowserExtensionClient.#chatPathPattern.exec(pathname);
    if (chatPath && ['GET', 'POST', 'DELETE'].includes(method))
    {
      return this.#handleChat(request, response, account, chatPath[1], searchParams);
    }

    this.#pruneExpiredState();
    const sessionPath = BrowserExtensionClient.#sessionPathPattern.exec(pathname);
    if (method === 'POST' && sessionPath)
    {
      return this.#handleBrowserSession(request, response, account, sessionPath[1]);
    }
    if (method === 'POST' && url === '/requests/browser-control')
    {
      return this.#handleBrowserControl(request, response, account);
    }

    const statusPath = BrowserExtensionClient.#statusPathPattern.exec(url);
    if (method === 'GET' && statusPath)
    {
      return this.#handleStatus(response, statusPath[1], account.uuid);
    }

    const resultPath = BrowserExtensionClient.#resultPathPattern.exec(url);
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

  async #subscribeToChat(response, account, streamId)
  {
    if (!await this.#chats.owns(account, streamId))
    {
      return this.#json(response, 404, { error: 'Chat introuvable.' });
    }
    if (response.destroyed) return;
    if (this.#stopping) return this.#json(response, 503, { error: 'Le service s’arrête.' });

    let subscribers = this.#chatSubscriptions.get(streamId);
    if (!subscribers)
    {
      subscribers = new Set();
      this.#chatSubscriptions.set(streamId, subscribers);
    }

    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
    subscribers.add(response);
    const heartbeat = setInterval(() => this.#writeChatEvent(response, ': heartbeat\n\n'), 15_000);
    response.once('close', () =>
    {
      clearInterval(heartbeat);
      subscribers.delete(response);
      if (!subscribers.size) this.#chatSubscriptions.delete(streamId);
    });
    this.#writeChatEvent(response, 'event: changed\ndata: {}\n\n');
  }

  #writeChatEvent(response, event)
  {
    if (!response.writableEnded && !response.destroyed && !response.write(event)) response.destroy();
  }

  #notifyChatChanged(streamId)
  {
    for (const response of this.#chatSubscriptions.get(streamId) ?? [])
    {
      this.#writeChatEvent(response, 'event: changed\ndata: {}\n\n');
    }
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
      return this.#json(response, 503, { error: 'Impossible de créer le chat browser extension.' });
    }
    return this.#json(response, 201, { streamId });
  }

  async #handleAttachment(response, account, streamId, fileId)
  {
    const stream = await this.#chats.owns(account, streamId);
    const file = stream?.uuid && await this.#attachment(stream.uuid, fileId);
    if (!file) return this.#json(response, 404, { error: 'Pièce jointe introuvable.' });
    response.writeHead(200, {
      'Content-Type': BrowserExtensionClient.#inlineImages.has(file.mimeType) ? file.mimeType : 'application/octet-stream',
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
      if (entry.done && Date.now() - entry.updatedAt > BrowserExtensionClient.#requestRetentionMs)
      {
        this.#requests.delete(id);
      }
    }
    for (const [streamId, control] of this.#browserControls)
    {
      if (control.expiresAt <= Date.now()) this.#setBrowserControl(streamId, null);
    }
    for (const [browserId, session] of this.#browserSessions)
    {
      if (session.expiresAt <= Date.now()) this.#closeBrowserSession(browserId);
    }
  }

  #closeBrowserSession(browserId)
  {
    const session = this.#browserSessions.get(browserId);
    this.#browserSessions.delete(browserId);
    session.pending?.reject(new Error(BrowserExtensionClient.#browserUnavailable));
    session.deliver?.(null);
  }

  async #handleBrowserSession(request, response, account, browserId)
  {
    const payload = await this.#readJson(request, 128 * 1024);
    if (payload.error) return this.#json(response, payload.status, { error: payload.error });
    if (this.#stopping) return this.#json(response, 503, { error: BrowserExtensionClient.#browserUnavailable });
    this.#pruneExpiredState();
    const { operation, actionId, result, error } = payload.data ?? {};
    const session = this.#browserSessions.get(browserId);
    if (operation === 'claim' && !session)
    {
      const { uuid: accountUuid, login } = account;
      this.#browserSessions.set(browserId, { accountUuid, login, expiresAt: Date.now() + BrowserExtensionClient.#remoteLeaseMs });
      return this.#json(response, 200, { browserId });
    }
    if (!session || session.accountUuid !== account.uuid)
    {
      return this.#json(response, 404, { error: BrowserExtensionClient.#browserUnavailable });
    }
    if (operation === 'release')
    {
      this.#closeBrowserSession(browserId);
      return this.#json(response, 200, { released: true });
    }
    if ((operation === 'check' || operation === 'result') && session.pending?.command.id === actionId
      && session.pending.delivered && session.pending.command.expiresAt > Date.now())
    {
      if (operation === 'result')
      {
        if (typeof error === 'string') session.pending.reject(new Error(error.slice(0, 500)));
        else session.pending.resolve(result);
      }
      return this.#json(response, 200, { accepted: true });
    }
    if (operation !== 'poll' || session.deliver)
    {
      return this.#json(response, 409, { error: 'Invalid browser session operation.' });
    }
    session.expiresAt = Date.now() + BrowserExtensionClient.#remoteLeaseMs;
    if (session.pending && !session.pending.delivered)
    {
      session.pending.delivered = true;
      return this.#json(response, 200, { action: session.pending.command });
    }
    await new Promise(resolve =>
    {
      const finish = (action) =>
      {
        clearTimeout(timer);
        response.off('close', onClose);
        delete session.deliver;
        if (!response.destroyed) this.#json(response, 200, { action });
        resolve();
      };
      const onClose = () => finish(null);
      const timer = setTimeout(onClose, 20_000);
      response.once('close', onClose);
      session.deliver = finish;
    });
  }

  listBrowserSessions()
  {
    this.#pruneExpiredState();
    return Array.from(this.#browserSessions, ([browserId, { login }]) => ({ browserId, login }));
  }

  async runBrowserSessionAction(browserId, type, params = {})
  {
    this.#pruneExpiredState();
    const session = this.#browserSessions.get(browserId);
    if (!session) throw new Error(BrowserExtensionClient.#browserUnavailable);
    if (session.pending) throw new Error('A browser extension action is already running.');

    const timeoutMs = type === 'execute-javascript' ? 35_000 : 15_000;
    const command = { id: randomUUID(), type, params, expiresAt: Date.now() + timeoutMs };
    let timer;
    try
    {
      return await new Promise((resolve, reject) =>
      {
        timer = setTimeout(() => reject(new Error('The browser extension action expired.')), timeoutMs);
        session.pending = { command, resolve, reject, delivered: Boolean(session.deliver) };
        if (session.deliver) session.deliver(command);
      });
    }
    finally
    {
      clearTimeout(timer);
      delete session.pending;
    }
  }

  async #handleBrowserControl(request, response, account)
  {
    const payload = await this.#readJson(request, 1024);
    if (payload.error) return this.#json(response, payload.status, { error: payload.error });
    const { streamId, controlId, operation } = payload.data ?? {};
    if (typeof streamId !== 'string' || !BrowserExtensionClient.#streamIdPattern.test(streamId)
      || (controlId !== null && (typeof controlId !== 'string' || !BrowserExtensionClient.#streamIdPattern.test(controlId)))
      || (operation !== undefined && (controlId === null || !['claim', 'renew', 'release'].includes(operation))))
    {
      return this.#json(response, 400, { error: 'Invalid browser control session.' });
    }
    if (!await this.#canUseStream(account, streamId))
    {
      return this.#json(response, 404, { error: 'Chat introuvable.' });
    }
    const current = this.#browserControls.get(streamId);
    if (operation === 'renew' && (current?.id !== controlId || current.expiresAt <= Date.now()))
    {
      return this.#json(response, 409, { error: 'Ce contrôle a expiré ou a été repris par une autre vue.' });
    }
    if (operation === 'release')
    {
      if (current?.id === controlId) this.#setBrowserControl(streamId, null);
      return this.#json(response, 200, { enabled: false });
    }

    this.#setBrowserControl(streamId, controlId);
    return this.#json(response, 200, { enabled: controlId !== null });
  }

  async #handleMessage(request, response, account)
  {
    const payload = await this.#readJson(request, Math.ceil(BrowserExtensionClient.maxAttachmentBytes * 4 / 3) + 32_768);
    if (payload.error)
    {
      return this.#json(response, payload.status, { error: payload.error });
    }
    const { message, streamId, domEvent, attachments: uploads = [] } = payload.data ?? {};
    if (typeof streamId !== 'string' || !BrowserExtensionClient.#streamIdPattern.test(streamId))
    {
      return this.#json(response, 400, { error: 'Identifiant de stream browser extension invalide.' });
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
    if (files.some(file => file.data.length > BrowserExtensionClient.maxFileBytes)
      || files.reduce((total, file) => total + file.data.length, 0) > BrowserExtensionClient.maxAttachmentBytes)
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
      if (typeof domEvent?.watchId !== 'string' || !BrowserExtensionClient.#streamIdPattern.test(domEvent.watchId)
        || !control || control.id !== domEvent.controlId || control.expiresAt <= Date.now())
      {
        return this.#json(response, 403, { error: 'Le déclencheur DOM ne dispose plus du contrôle du navigateur.' });
      }
    }

    const active = this.#activeRequests.get(streamId);
    if (this.#deletingStreams.has(streamId) || (active && domEvent))
    {
      return this.#json(response, 409, { error: 'Une demande est déjà en cours pour ce profil browser extension.' });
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
      this.#notifyChatChanged(streamId);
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

  async listStreams(streamId)
  {
    if (streamId === undefined)
    {
      return await this.#chats.listAgentStreams(this.#integration.agentUid);
    }

    const request = this.#activeRequests.get(streamId);

    if (!request?.accountUuid)
    {
      throw new Error('Listing browser extension streams requires an active request from an authenticated browser extension account.');
    }

    const { chats } = await this.#chats.chats({ uuid: request.accountUuid });
    return chats.map(({ id, title }) => ({ streamId: id, label: title || null }));
  }

  async listStreamUsers(streamId)
  {
    return await this.#chats.listStreamUsers(this.#integration.agentUid, streamId);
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
    return Boolean(await this.#chats.owns(account, streamId));
  }

  #setBrowserControl(streamId, controlId)
  {
    const action = this.#activeRequests.get(streamId)?.action;
    if (action && action.command.controlId !== controlId)
    {
      action.finish(null, BrowserExtensionClient.#browserUnavailable);
    }
    if (controlId === null) this.#browserControls.delete(streamId);
    else this.#browserControls.set(streamId, { id: controlId, expiresAt: Date.now() + BrowserExtensionClient.#controlLeaseMs });
  }

  async runBrowserAction(streamId, type, params = {})
  {
    if (this.#stopping) throw new Error(BrowserExtensionClient.#browserUnavailable);
    const entry = this.#activeRequests.get(streamId);
    const control = this.#browserControls.get(streamId);
    if (!entry || !control || control.expiresAt <= Date.now())
    {
      throw new Error(BrowserExtensionClient.#browserUnavailable);
    }
    if (entry.action)
    {
      throw new Error('A browser extension action is already running.');
    }

    try
    {
      return await new Promise((resolve, reject) =>
      {
        const requiresApproval = type === 'execute-javascript';
        const timeoutMs = requiresApproval ? 90_000 : 15_000;
        const timeoutError = requiresApproval ? 'The browser extension JavaScript request expired.' : BrowserExtensionClient.#browserUnavailable;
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
      return this.#json(response, 404, { error: 'Action browser extension expirée.' });
    }
    const maxBytes = action.command.type === 'screenshot' ? Math.ceil(BrowserExtensionClient.maxFileBytes * 4 / 3) + 1024 : 64 * 1024;
    const payload = await this.#readJson(request, maxBytes);
    if (payload.error)
    {
      action.finish(null, payload.error);
      return this.#json(response, payload.status, { error: payload.error });
    }
    const control = this.#browserControls.get(entry.streamId);
    if (entry.action !== action || control?.id !== action.command.controlId || control.expiresAt <= Date.now())
    {
      return this.#json(response, 404, { error: 'Action browser extension expirée.' });
    }
    const error = typeof payload.data?.error === 'string' ? payload.data.error.slice(0, 500) : null;
    action.finish(payload.data?.result, error);
    return this.#json(response, 200, { accepted: true });
  }

  async sendMessage(streamId, publishMessage)
  {
    if (!BrowserExtensionClient.#streamIdPattern.test(streamId) || this.#deletingStreams.has(streamId)
      || !(await this.listStreamUsers(streamId)).length)
    {
      throw new Error('Unknown or unavailable browser extension conversation. Use browser_extension_list_streams to choose a destination.');
    }

    const published = await publishMessage();
    this.#notifyChatChanged(streamId);
    return published;
  }

  async sendReply(streamId, publishReply)
  {
    const entry = this.#activeRequests.get(streamId);
    if (!entry || entry.done)
    {
      await this.sendMessage(streamId, () => publishReply(null));
      return;
    }
    if (entry.replies.length >= 50)
    {
      throw new Error('browser extension reply limit reached.');
    }
    entry.replies.push(await publishReply(entry.requestId));
    entry.updatedAt = Date.now();
    this.#notifyChatChanged(streamId);
  }

  #finishRequest(entry)
  {
    entry.action?.finish(null, BrowserExtensionClient.#browserUnavailable);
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
