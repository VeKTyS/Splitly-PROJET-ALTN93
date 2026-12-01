import express, { type ErrorRequestHandler } from 'express';
import { z, ZodError } from 'zod';
import { computeBalances, computeSettlements } from './domain/balances';
import type { ExpenseViewRepository } from './repositories/expense-view.repository';

const groupIdSchema = z.coerce.number().int().positive();

/**
 * Construit l'app sans demarrer le serveur : les tests l'appellent avec leurs propres dependances,
 * index.ts l'appelle avec les vraies. Une seule route : pas besoin de controller ni de router a part.
 */
export function createApp(expenses: ExpenseViewRepository) {
  const app = express();
  app.disable('x-powered-by'); // ne pas annoncer la techno utilisee

  // Sonde pour Kubernetes (readiness/liveness).
  app.get('/health', (_req, res) => {
    res.json({ status: 'UP' });
  });

  // Un groupe inconnu renvoie des listes vides : ce service ne connait que les depenses, pas les groupes.
  app.get('/api/balances/:groupId', async (req, res) => {
    const groupId = groupIdSchema.parse(req.params.groupId);
    const balances = computeBalances(await expenses.findByGroup(groupId));
    res.json({ balances, settlements: computeSettlements(balances) });
  });

  app.use((req, res) => {
    sendProblem(res, 404, 'Not Found', `Route ${req.method} ${req.path} inconnue`);
  });

  app.use(errorHandler);
  return app;
}

/** Erreurs au format RFC 9457 (application/problem+json). */
const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    sendProblem(res, 400, 'Bad Request', 'Identifiant de groupe invalide');
    return;
  }
  // Erreur inattendue : on la logge, mais on ne renvoie jamais le detail (stack, message interne) au client.
  console.error(err);
  sendProblem(res, 500, 'Internal Server Error', 'Erreur interne');
};

function sendProblem(res: express.Response, status: number, title: string, detail: string) {
  res.status(status).type('application/problem+json').json({ type: 'about:blank', title, status, detail });
}
