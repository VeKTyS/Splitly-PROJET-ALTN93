import { type ChannelModel, type ConfirmChannel, connect } from 'amqplib';
import { randomUUID } from 'node:crypto';
import { EventBusUnavailableError } from '../lib/errors';
import type { EventPublisher, ExpenseEvent } from './event-publisher';

/** Point d'entree des evenements dans RabbitMQ. expense-service ne sait pas qui les ecoute. */
const EXCHANGE = 'splitly.events';
const CONFIRM_TIMEOUT_MS = 3000;
/**
 * Delai maximum d'une tentative de connexion. Quand le pod RabbitMQ est remplace, Kubernetes peut laisser une
 * tentative sans reponse : sans ce delai, elle bloque les suivantes pendant 2 minutes.
 */
const CONNECT_TIMEOUT_MS = 5000;

export class RabbitMqEventPublisher implements EventPublisher {
  private channel: ConfirmChannel | null = null; // null = pas connecte
  private connection: { close(): Promise<void> } | null = null;

  /** Ne bloque pas le demarrage : amqplib se connecte, et se reconnecte, en arriere-plan. */
  static async start(url: string, connectTimeoutMs = CONNECT_TIMEOUT_MS): Promise<RabbitMqEventPublisher> {
    const publisher = new RabbitMqEventPublisher();
    const connection = await connect(url, {
      timeout: connectTimeoutMs,
      recovery: {
        waitForConnect: false,
        initialDelay: 500,
        maxDelay: 5000,
        maxRetries: Infinity,
        setup: (model: ChannelModel) => publisher.openChannel(model), // rappele a chaque reconnexion
      },
    });
    connection.on('error', (err: Error) => console.error('RabbitMQ :', err.message));
    connection.on('connect-failed', (err: Error) => console.error('RabbitMQ injoignable :', err.message));
    publisher.connection = connection;
    return publisher;
  }

  assertAvailable() {
    if (!this.channel) {
      throw new EventBusUnavailableError();
    }
  }

  async publish(event: ExpenseEvent): Promise<void> {
    const channel = this.channel;
    if (!channel) {
      throw new EventBusUnavailableError();
    }
    const eventId = randomUUID();
    const message = { eventId, type: event.type, occurredAt: new Date().toISOString(), data: event.data };

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('pas de confirmation de RabbitMQ')), CONFIRM_TIMEOUT_MS);
      channel.publish(
        EXCHANGE,
        event.type, // la "routing key" : chaque file choisit les types qu'elle veut recevoir
        Buffer.from(JSON.stringify(message)),
        // persistent : le message est ecrit sur disque, il survit a un redemarrage de RabbitMQ.
        { persistent: true, contentType: 'application/json', messageId: eventId },
        // Appele quand RabbitMQ confirme (ou refuse) le message.
        (err) => {
          clearTimeout(timer);
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        },
      );
    });
  }

  async close() {
    await this.connection?.close();
  }

  private async openChannel(model: ChannelModel) {
    const channel = await model.createConfirmChannel();
    channel.on('error', (err: Error) => console.error('RabbitMQ (canal) :', err.message));
    channel.on('close', () => {
      // Ne pas effacer un canal plus recent, ouvert entre-temps par une reconnexion.
      if (this.channel === channel) {
        this.channel = null;
      }
    });
    await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
    this.channel = channel;
    console.log('RabbitMQ connecte');
  }
}
