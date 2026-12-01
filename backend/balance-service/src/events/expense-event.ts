import { z } from 'zod';

const id = z.number().int().positive();

/**
 * Les evenements d'expense-service, tels qu'on les attend. On verifie leur contenu comme celui d'une requete HTTP.
 * Un champ en plus est ignore : expense-service peut enrichir ses evenements sans nous casser.
 */
export const expenseEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('expense.created'),
    data: z.object({
      expenseId: id,
      groupId: id,
      payerId: id,
      amountCents: z.number().int().positive(),
      beneficiaryIds: z.array(id).min(1),
    }),
  }),
  z.object({
    type: z.literal('expense.deleted'),
    data: z.object({ expenseId: id }),
  }),
]);

export type ExpenseEvent = z.infer<typeof expenseEventSchema>;
export type ExpenseCreated = Extract<ExpenseEvent, { type: 'expense.created' }>['data'];
