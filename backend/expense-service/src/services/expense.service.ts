import type { GroupDirectory } from '../clients/group-directory';
import type { EventPublisher, ExpenseEvent } from '../events/event-publisher';
import { NotFoundError, RuleViolationError } from '../lib/errors';
import type { Expense, ExpenseRepository, NewExpense } from '../repositories/expense.repository';

export class ExpenseService {
  constructor(
    private readonly repository: ExpenseRepository,
    private readonly groups: GroupDirectory,
    private readonly events: EventPublisher,
  ) {}

  /** RG3 : le payeur et les beneficiaires doivent appartenir au groupe. On le demande a group-service. */
  async create(expense: NewExpense): Promise<Expense> {
    const participantIds = await this.groups.getParticipantIds(expense.groupId);
    if (participantIds === null) {
      throw new NotFoundError(`Groupe ${expense.groupId} introuvable`);
    }

    const members = new Set(participantIds);
    if (!members.has(expense.payerId)) {
      throw new RuleViolationError(`Le payeur ${expense.payerId} ne fait pas partie du groupe ${expense.groupId}`);
    }
    const outsiders = expense.beneficiaryIds.filter((id) => !members.has(id));
    if (outsiders.length > 0) {
      throw new RuleViolationError(`Beneficiaire(s) ${outsiders.join(', ')} hors du groupe ${expense.groupId}`);
    }

    this.events.assertAvailable();
    const created = await this.repository.create(expense);
    await this.announce({
      type: 'expense.created',
      data: {
        expenseId: created.id,
        groupId: created.groupId,
        payerId: created.payerId,
        amountCents: created.amountCents,
        beneficiaryIds: created.beneficiaryIds,
      },
    });
    return created;
  }

  listByGroup(groupId: number): Promise<Expense[]> {
    return this.repository.findByGroup(groupId);
  }

  async delete(id: number): Promise<void> {
    this.events.assertAvailable();
    if (!(await this.repository.delete(id))) {
      throw new NotFoundError(`Depense ${id} introuvable`);
    }
    await this.announce({ type: 'expense.deleted', data: { expenseId: id } });
  }

  /**
   * La base est deja modifiee : si l'envoi echoue ici, renvoyer une erreur pousserait l'utilisateur
   * a recommencer, donc a creer la depense en double. On garde une trace pour corriger le solde a la main.
   */
  private async announce(event: ExpenseEvent): Promise<void> {
    try {
      await this.events.publish(event);
    } catch (err) {
      const reason = err instanceof Error ? err.message : err;
      console.error(`EVENEMENT PERDU ${event.type} (depense ${event.data.expenseId}) :`, reason);
    }
  }
}
