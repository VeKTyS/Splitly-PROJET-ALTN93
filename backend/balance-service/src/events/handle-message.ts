import type { ExpenseViewRepository } from '../repositories/expense-view.repository';
import { expenseEventSchema } from './expense-event';

/**
 * Ce qu'il faut repondre a RabbitMQ :
 * - ack    : traite, RabbitMQ peut l'oublier ;
 * - reject : message invalide, le relire ne le reparera pas ;
 * - retry  : panne passagere (base injoignable), a remettre dans la file.
 */
export type Outcome = 'ack' | 'reject' | 'retry';

/** Traite un message. Ne connait pas RabbitMQ, donc se teste sans lui. */
export async function handleMessage(content: string, expenses: ExpenseViewRepository): Promise<Outcome> {
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch {
    console.error('Evenement rejete : JSON invalide');
    return 'reject';
  }

  const parsed = expenseEventSchema.safeParse(json);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    console.error('Evenement rejete, champs en cause :', fields);
    return 'reject';
  }

  const event = parsed.data;
  try {
    if (event.type === 'expense.created') {
      await expenses.add(event.data);
    } else {
      await expenses.markDeleted(event.data.expenseId);
    }
  } catch (err) {
    console.error('Evenement a retenter :', err instanceof Error ? err.message : err);
    return 'retry';
  }
  console.log(`evenement traite : ${event.type} (depense ${event.data.expenseId})`);
  return 'ack';
}
