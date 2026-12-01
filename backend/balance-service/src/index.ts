import { createApp } from './app';
import { env } from './config/env';
import { openDatabase } from './db/database';
import { startConsumer } from './events/rabbitmq-consumer';
import { SqlExpenseViewRepository } from './repositories/expense-view.repository';

async function main() {
  const db = await openDatabase(env.DATABASE_URL);
  // On n'affiche jamais DATABASE_URL ni RABBITMQ_URL : elles peuvent contenir un mot de passe.
  console.log(`base de donnees : ${env.DATABASE_URL ? 'PostgreSQL' : 'en memoire (pg-mem)'}`);

  const expenses = new SqlExpenseViewRepository(db);
  const consumer = await startConsumer(env.RABBITMQ_URL, expenses);
  const server = createApp(expenses).listen(env.PORT, () => {
    console.log(`balance-service ecoute sur le port ${env.PORT}`);
  });

  // Kubernetes envoie SIGTERM avant de tuer le pod : on finit les requetes, on ferme RabbitMQ et la base, puis on sort.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      console.log(`${signal} recu, arret du serveur`);
      server.close(() => {
        Promise.allSettled([consumer.close(), db.end()]).finally(() => process.exit(0));
      });
    });
  }
}

main().catch((err) => {
  // Base injoignable au demarrage : on s'arrete, Kubernetes redemarrera le pod.
  console.error('Demarrage impossible :', err instanceof Error ? err.message : err);
  process.exit(1);
});
