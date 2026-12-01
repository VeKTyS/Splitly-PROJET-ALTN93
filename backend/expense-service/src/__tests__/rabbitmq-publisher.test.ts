import { type AddressInfo, createServer, type Server, type Socket } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RabbitMqEventPublisher } from '../events/rabbitmq-publisher';

/**
 * Bug vu dans Kubernetes : apres le remplacement du pod RabbitMQ, une tentative de connexion restait sans
 * reponse pendant 2 minutes et bloquait les suivantes. Ce faux RabbitMQ accepte la connexion mais ne repond jamais.
 */
describe('RabbitMqEventPublisher', () => {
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
    const publisher = await RabbitMqEventPublisher.start(url, 100);

    await vi.waitFor(() => expect(sockets.length).toBeGreaterThanOrEqual(2), { timeout: 3000 });

    await publisher.close();
  });
});
