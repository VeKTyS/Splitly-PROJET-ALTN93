import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import type { GroupDirectory } from '../clients/group-directory';
import type { EventPublisher, ExpenseEvent } from '../events/event-publisher';
import { EventBusUnavailableError, NotFoundError, RuleViolationError } from '../lib/errors';
import { ExpenseService } from '../services/expense.service';
import { memoryRepository } from './memory-db';

const fakeGroups: GroupDirectory = {
  async getParticipantIds() {
    return [10, 11];
  },
};

const hotel = {
  groupId: 1,
  label: 'Hotel',
  amountCents: 9000,
  payerId: 10,
  beneficiaryIds: [10, 11],
  category: 'logement',
  date: '2026-11-20',
};

/** Faux broker : retient les evenements, et peut simuler une panne avant ou pendant l'envoi. */
class FakePublisher implements EventPublisher {
  readonly published: ExpenseEvent[] = [];
  available = true;
  failOnPublish = false;

  assertAvailable() {
    if (!this.available) {
      throw new EventBusUnavailableError();
    }
  }

  async publish(event: ExpenseEvent) {
    if (this.failOnPublish) {
      throw new Error('connexion coupee');
    }
    this.published.push(event);
  }

  async close() {}
}

describe('Evenements publies par ExpenseService', () => {
  let publisher: FakePublisher;
  let service: ExpenseService;

  beforeEach(async () => {
    publisher = new FakePublisher();
    service = new ExpenseService(await memoryRepository(), fakeGroups, publisher);
  });

  it('une creation publie expense.created, avec seulement ce qui sert au calcul', async () => {
    const { id } = await service.create(hotel);

    expect(publisher.published).toEqual([
      {
        type: 'expense.created',
        data: { expenseId: id, groupId: 1, payerId: 10, amountCents: 9000, beneficiaryIds: [10, 11] },
      },
    ]);
  });

  it('une suppression publie expense.deleted', async () => {
    const { id } = await service.create(hotel);

    await service.delete(id);

    expect(publisher.published.at(-1)).toEqual({ type: 'expense.deleted', data: { expenseId: id } });
  });

  it('une operation refusee ne publie rien', async () => {
    await expect(service.create({ ...hotel, payerId: 99 })).rejects.toBeInstanceOf(RuleViolationError);
    await expect(service.delete(404)).rejects.toBeInstanceOf(NotFoundError);

    expect(publisher.published).toEqual([]);
  });

  it('broker injoignable : creation et suppression sont refusees, et la base ne change pas', async () => {
    const { id } = await service.create(hotel);
    publisher.available = false;

    await expect(service.create(hotel)).rejects.toBeInstanceOf(EventBusUnavailableError);
    await expect(service.delete(id)).rejects.toBeInstanceOf(EventBusUnavailableError);

    expect((await service.listByGroup(1)).map((e) => e.id)).toEqual([id]);
  });

  it('broker injoignable : l API repond 503, sans detail technique', async () => {
    publisher.available = false;

    const res = await request(createApp(service)).post('/api/expenses').send(hotel);

    expect(res.status).toBe(503);
    expect(res.body.detail).toBe('Impossible de modifier les depenses pour le moment');
  });

  it('envoi rate apres l enregistrement : la depense est gardee et la perte est tracee', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    publisher.failOnPublish = true;

    const { id } = await service.create(hotel);

    expect(await service.listByGroup(1)).toHaveLength(1);
    expect(error).toHaveBeenCalledWith(`EVENEMENT PERDU expense.created (depense ${id}) :`, 'connexion coupee');
    error.mockRestore();
  });
});
