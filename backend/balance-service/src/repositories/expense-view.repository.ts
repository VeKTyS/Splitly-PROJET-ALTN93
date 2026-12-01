import type { Pool } from 'pg';
import type { SharedExpense } from '../domain/balances';
import type { ExpenseCreated } from '../events/expense-event';

/**
 * Notre copie des depenses. RabbitMQ peut livrer deux fois le meme message : les deux ecritures sont
 * donc idempotentes (les rejouer ne change rien), et leur ordre d'arrivee ne compte pas.
 */
export interface ExpenseViewRepository {
  add(expense: ExpenseCreated): Promise<void>;
  markDeleted(expenseId: number): Promise<void>;
  findByGroup(groupId: number): Promise<SharedExpense[]>;
}

interface ExpenseViewRow {
  payer_id: number;
  amount_cents: number;
  beneficiary_ids: number[];
}

export class SqlExpenseViewRepository implements ExpenseViewRepository {
  constructor(private readonly db: Pool) {}

  async add(e: ExpenseCreated): Promise<void> {
    // Deja connue, ou deja supprimee : on ne touche a rien.
    await this.db.query(
      `INSERT INTO expense_view (expense_id, group_id, payer_id, amount_cents, beneficiary_ids)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (expense_id) DO NOTHING`,
      [e.expenseId, e.groupId, e.payerId, e.amountCents, e.beneficiaryIds],
    );
  }

  async markDeleted(expenseId: number): Promise<void> {
    // On marque la ligne au lieu de l'effacer : un "created" livre en retard ne la fera pas revenir.
    await this.db.query(
      `INSERT INTO expense_view (expense_id, deleted) VALUES ($1, true)
       ON CONFLICT (expense_id) DO UPDATE SET deleted = true`,
      [expenseId],
    );
  }

  async findByGroup(groupId: number): Promise<SharedExpense[]> {
    const { rows } = await this.db.query<ExpenseViewRow>(
      `SELECT payer_id, amount_cents, beneficiary_ids FROM expense_view
       WHERE group_id = $1 AND NOT deleted ORDER BY expense_id`,
      [groupId],
    );
    return rows.map((row) => ({
      payerId: row.payer_id,
      amountCents: row.amount_cents,
      beneficiaryIds: [...row.beneficiary_ids],
    }));
  }
}
