import { randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { ServerComponent } from '../ServerComponent.js';

export class DockerServerComponent extends ServerComponent
{
  path = '/docker';
  permission = 'docker:use';
  #server;
  #clients = new Map();
  #heartbeat;

  async start()
  {
    this.#server = new WebSocketServer({ noServer: true, maxPayload: 131072 });
    this.#heartbeat = setInterval(() =>
    {
      for (const client of this.#clients.values())
      {
        if (!client.alive) client.socket.terminate();
        else
        {
          client.alive = false;
          client.socket.ping();
        }
      }
    }, 30_000);
    this.#heartbeat.unref();
  }

  handleUpgrade(request, socket, head, account, authenticate)
  {
    if (request.headers['x-smith-docker-mode'] !== 'docker-shell-confirm-v1')
    {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    let name;
    let directory;
    let hostDirectory;
    try
    {
      name = decodeURIComponent(request.headers['x-smith-docker-name'] ?? '');
      directory = decodeURIComponent(request.headers['x-smith-directory'] ?? '');
      hostDirectory = decodeURIComponent(request.headers['x-smith-host-directory'] ?? '');
    }
    catch (error)
    {
      if (!(error instanceof URIError)) throw error;
    }
    if (!name || name.length > 255 || !directory || directory.length > 1024 || hostDirectory === undefined || hostDirectory.length > 1024 ||
      /[\u0000-\u001f\u007f]/.test(`${name}${directory}${hostDirectory}`))
    {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }

    this.#server.handleUpgrade(request, socket, head, (connection) =>
    {
      const id = randomUUID();
      const client = { id, name, directory, hostDirectory, socket: connection, accountUuid: account.uuid, authenticate, alive: true, pending: null };
      this.#clients.set(id, client);
      connection.on('error', () => connection.terminate());
      connection.on('pong', () => { client.alive = true; });
      connection.once('close', () =>
      {
        this.#clients.delete(id);
        client.pending?.finish(new Error('Docker workspace disconnected.'));
      });
      connection.on('message', (raw, isBinary) => this.#receive(client, raw, isBinary));
      connection.send(JSON.stringify({ type: 'connected', id }));
    });
  }

  #receive(client, raw, isBinary)
  {
    if (isBinary) return client.socket.close(1003);
    let message;
    try
    {
      message = JSON.parse(raw.toString());
    }
    catch
    {
      return client.socket.close(1007);
    }
    const { pending } = client;
    if (!pending || message?.type !== 'result' || message.id !== pending.id) return;
    if (message.status === 'denied') return pending.finish(new Error('Operation declined in the Docker workspace.'));
    if (message.status === 'failed') return pending.finish(new Error('Operation could not run in the Docker workspace.'));
    const { stdout, stderr, exitCode } = message;
    if (message.status !== 'completed' || typeof stdout !== 'string' || typeof stderr !== 'string' || !Number.isInteger(exitCode))
    {
      return pending.finish(new Error('Invalid operation result.'));
    }
    pending.finish(null, { stdout, stderr, exitCode });
  }

  async list()
  {
    const visible = await Promise.all([...this.#clients.values()].map(async client =>
    {
      if (!await this.#isAvailable(client)) return null;
      const { id, name, directory, hostDirectory } = client;
      return hostDirectory ? { id, name, directory, hostDirectory } : { id, name, directory };
    }));
    return visible.filter(Boolean);
  }

  async #isAvailable(client)
  {
    if (client.socket.readyState !== WebSocket.OPEN) return false;
    if ((await client.authenticate())?.uuid !== client.accountUuid)
    {
      client.socket.close(1008);
      return false;
    }
    return client.socket.readyState === WebSocket.OPEN;
  }

  async execute(clientId, command)
  {
    if (typeof command !== 'string' || !command.trim() || command.length > 16384 || command.includes('\0'))
    {
      throw new Error('Invalid shell command.');
    }
    const client = this.#clients.get(clientId);
    if (!client || !await this.#isAvailable(client))
    {
      throw new Error('Docker workspace not available.');
    }
    if (client.pending) throw new Error('Docker workspace already has a pending operation.');

    return await new Promise((resolve, reject) =>
    {
      const id = randomUUID();
      const finish = (error, result) =>
      {
        if (client.pending?.id !== id) return;
        clearTimeout(timeout);
        client.pending = null;
        if (error) reject(error);
        else resolve(result);
      };
      const timeout = setTimeout(() =>
      {
        client.socket.close(1000);
        finish(new Error('Command timed out.'));
      }, 130_000);
      client.pending = { id, finish };
      client.socket.send(JSON.stringify({ type: 'execute', id, command }), error => { if (error) finish(error); });
    });
  }

  async stop()
  {
    clearInterval(this.#heartbeat);
    for (const client of this.#clients.values()) client.socket.terminate();
    await new Promise((resolve, reject) => this.#server.close(error => error ? reject(error) : resolve()));
  }
}