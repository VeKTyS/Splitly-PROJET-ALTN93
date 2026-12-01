import { type Channel, type ChannelModel, connect, type ConsumeMessage } from 'amqplib';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ExpenseViewRepository } from '../repositories/expense-view.repository';
import { handleMessage } from './handle-message';

const EXCHANGE = 'splitly.events';
/** Notre file. Elle reste dans RabbitMQ quand le service est arrete, et garde les messages en attendant. */
const QUEUE = 'balance-service.expenses';
const EVENT_TYPES = ['expense.created', 'expense.deleted'];
const RETRY_DELAY_MS = 1000;
/**
 * Delai maximum d'une tentative de connexion. Quand le pod RabbitMQ est remplace, Kubernetes peut laisser une
 * tentative sans reponse : sans ce delai, elle bloque les suivantes pendant 2 minutes.
 */
const CONNECT_TIMEOUT_MS = 5000;

/** Ecoute les evenements. Ne bloque pas le demarrage : amqplib se connecte, et se reconnecte, en arriere-plan. */
export async function startConsumer(
  url: string,
  expenses: ExpenseViewRepository,
  connectTimeoutMs = CONNECT_TIMEOUT_MS,
): Promise<{ close(): Promise<void> }> {
  const connection = await connect(url, {
    timeout: connectTimeoutMs,
    recovery: {
      waitForConnect: false,
      initialDelay: 500,
      maxDelay: 5000,
      maxRetries: Infinity,
      setup: (model: ChannelModel) => listen(model, expenses), // rappele a chaque reconnexion
    },
  });
  connection.on('error', (err: Error) => console.error('RabbitMQ :', err.message));
  connection.on('connect-failed', (err: Error) => console.error('RabbitMQ injoignable :', err.message));
  return connection;
}

async function listen(model: ChannelModel, expenses: ExpenseViewRepository) {
  const channel = await model.createChannel();
  channel.on('error', (err: Error) => console.error('RabbitMQ (canal) :', err.message));

  // durable : l'exchange et la file survivent a un redemarrage de RabbitMQ.
  await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
  await channel.assertQueue(QUEUE, { durable: true });
  for (const type of EVENT_TYPES) {
    await channel.bindQueue(QUEUE, EXCHANGE, type);
  }
  // Un message a la fois : RabbitMQ attend notre reponse avant d'envoyer le suivant.
  await channel.prefetch(1);
  await channel.consume(QUEUE, (message) => {
    if (message === null) {
      // File supprimee cote RabbitMQ : on n'ecoute plus rien. On s'arrete, Kubernetes relancera le service.
      console.error("RabbitMQ a arrete l'ecoute de la file");
      process.exit(1);
    }
    void onMessage(channel, message, expenses);
  });
  console.log(`RabbitMQ connecte, ecoute de la file ${QUEUE}`);
}

async function onMessage(channel: Channel, message: ConsumeMessage, expenses: ExpenseViewRepository) {
  const outcome = await handleMessage(message.content.toString(), expenses);
  if (outcome === 'retry') {
    await sleep(RETRY_DELAY_MS); // sinon le message reviendrait en boucle, sans pause
  }
  try {
    if (outcome === 'ack') {
      channel.ack(message);
    } else {
      channel.nack(message, false, outcome === 'retry');
    }
  } catch (err) {
    // Connexion perdue entre-temps : RabbitMQ relivrera le message, et le traiter deux fois ne change rien.
    console.error('Reponse a RabbitMQ impossible :', err instanceof Error ? err.message : err);
  }
}
