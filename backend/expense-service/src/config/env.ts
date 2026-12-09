import { z } from 'zod';

const envSchema = z.object({
  // 8081 par defaut pour ne pas entrer en conflit avec group-service (8080) quand on lance les deux en local.
  PORT: z.coerce.number().int().min(1).max(65535).default(8081),
  // Adresse de group-service. Dans Kubernetes : http://group-service:8080 (le nom du Service).
  GROUP_SERVICE_URL: z.url().default('http://localhost:8080'),
  // Delais de l'appel a group-service, en millisecondes : ouvrir la connexion, puis attendre la reponse.
  GROUP_SERVICE_CONNECT_TIMEOUT_MS: z.coerce.number().int().positive().default(2000),
  GROUP_SERVICE_READ_TIMEOUT_MS: z.coerce.number().int().positive().default(3000),
  // Absent : base en memoire. Present (Kubernetes) : postgres://utilisateur:motdepasse@hote:5432/expenses_db
  DATABASE_URL: z.string().min(1).optional(),
  // Absent : aucun evenement envoye. Present : amqp://utilisateur:motdepasse@hote:5672
  RABBITMQ_URL: z.string().min(1).optional(),
});

/** Lu une seule fois au demarrage : une variable invalide fait planter le service tout de suite, pas en pleine requete. */
export const env = envSchema.parse(process.env);
