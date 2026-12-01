import { type AddressInfo, createServer, type Server, type Socket } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startConsumer } from '../events/rabbitmq-consumer';
import { memoryRepository } from './memory-db';

/**
 * Bug vu dans Kubernetes : apres le remplacement du pod RabbitMQ, une tentative de connexion restait sans
 * reponse pendant 2 minutes et bloquait les suivantes. Ce faux RabbitMQ accepte la connexion mais ne repond jamais.
 */
describe('startConsumer', () => {
  let silentServer: Server;
  let url: string;
  const sockets: Socket[] = [];

  beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    silentServer = createServer((socket) => {
      socket.on('error', () => {});
      sockets.push(socket);
    });
    await new Promise<void>((resolve) => silentServer.listen(0, '127.0.0.1', resolve));
    url = `amqp://127.0.0.1:${(silentServer.address() as AddressInfo).port}`;
  });

  afterEach(() => {
    for (const socket of sockets.splice(0)) {
      socket.destroy();
    }
    silentServer.close();
    vi.restoreAllMocks();
  });

  it('abandonne une connexion sans reponse et en tente une autre', async () => {
    const consumer = await startConsumer(url, await memoryRepository(), 100);

    await vi.waitFor(() => expect(sockets.length).toBeGreaterThanOrEqual(2), { timeout: 3000 });

    await consumer.close();
  });
});
