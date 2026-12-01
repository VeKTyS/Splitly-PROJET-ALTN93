import { z } from 'zod';

const envSchema = z.object({
  // 8082 par defaut : group-service utilise 8080 et expense-service 8081.
  PORT: z.coerce.number().int().min(1).max(65535).default(8082),
  // Absent : base en memoire. Present (Kubernetes) : postgres://utilisateur:motdepasse@hote:5432/balances_db
  DATABASE_URL: z.string().min(1).optional(),
  // Ce service ne sert a rien sans evenements : il vise RabbitMQ en local par defaut.
  RABBITMQ_URL: z.string().min(1).default('amqp://localhost:5672'),
});

/** Lu une seule fois au demarrage : une variable invalide fait planter le service tout de suite, pas en pleine requete. */
export const env = envSchema.parse(process.env);
