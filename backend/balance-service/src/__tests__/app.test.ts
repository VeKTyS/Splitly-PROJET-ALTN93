import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import type { ExpenseViewRepository } from '../repositories/expense-view.repository';
import { memoryRepository } from './memory-db';

describe('API /api/balances', () => {
  let expenses: ExpenseViewRepository;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    expenses = await memoryRepository();
    app = createApp(expenses);
  });

  it('renvoie les soldes et les remboursements du groupe demande, et seulement de lui', async () => {
    await expenses.add({ expenseId: 1, groupId: 1, payerId: 10, amountCents: 1000, beneficiaryIds: [10, 11] });
    await expenses.add({ expenseId: 2, groupId: 2, payerId: 20, amountCents: 5000, beneficiaryIds: [21] });

    await request(app)
      .get('/api/balances/1')
      .expect(200, {
        balances: [
          { participantId: 10, balanceCents: 500 },
          { participantId: 11, balanceCents: -500 },
        ],
        settlements: [{ fromParticipantId: 11, toParticipantId: 10, amountCents: 500 }],
      });
  });

  it('groupe sans depense : listes vides', async () => {
    await request(app).get('/api/balances/42').expect(200, { balances: [], settlements: [] });
  });

  it('identifiant invalide -> 400', async () => {
    const res = await request(app).get('/api/balances/abc').expect(400);

    expect(res.headers['content-type']).toContain('application/problem+json');
  });

  it('GET /health renvoie UP', async () => {
    await request(app).get('/health').expect(200, { status: 'UP' });
  });
});
