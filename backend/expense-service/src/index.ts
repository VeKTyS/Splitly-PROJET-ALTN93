import { createApp } from './app';
import { HttpGroupDirectory } from './clients/group-directory';
import { env } from './config/env';
import { openDatabase } from './db/database';
import { NoEventPublisher } from './events/event-publisher';
import { RabbitMqEventPublisher } from './events/rabbitmq-publisher';
import { SqlExpenseRepository } from './repositories/expense.repository';
import { ExpenseService } from './services/expense.service';

async function main() {
  const db = await openDatabase(env.DATABASE_URL);
  // On n'affiche jamais DATABASE_URL : elle contient le mot de passe.
  console.log(`base de donnees : ${env.DATABASE_URL ? 'PostgreSQL' : 'en memoire (pg-mem)'}`);

  // Meme regle pour RABBITMQ_URL.
  const events = env.RABBITMQ_URL ? await RabbitMqEventPublisher.start(env.RABBITMQ_URL) : new NoEventPublisher();
  console.log(`evenements : ${env.RABBITMQ_URL ? 'RabbitMQ' : 'desactives (RABBITMQ_URL absent)'}`);

  const service = new ExpenseService(
    new SqlExpenseRepository(db),
    new HttpGroupDirectory(env.GROUP_SERVICE_URL, {
      connectTimeoutMs: env.GROUP_SERVICE_CONNECT_TIMEOUT_MS,
      readTimeoutMs: env.GROUP_SERVICE_READ_TIMEOUT_MS,
    }),
    events,
  );
  const server = createApp(service).listen(env.PORT, () => {
    console.log(`expense-service ecoute sur le port ${env.PORT} (group-service : ${env.GROUP_SERVICE_URL})`);
  });

  // Kubernetes envoie SIGTERM avant de tuer le pod : on finit les requetes en cours, on ferme RabbitMQ et la base, puis on sort.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      console.log(`${signal} recu, arret du serveur`);
      server.close(() => {
        Promise.allSettled([events.close(), db.end()]).finally(() => process.exit(0));
      });
    });
  }
}

main().catch((err) => {
  // Base injoignable au demarrage : on s'arrete, Kubernetes redemarrera le pod.
  console.error('Demarrage impossible :', err instanceof Error ? err.message : err);
  process.exit(1);
});
