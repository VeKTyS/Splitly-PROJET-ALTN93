import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleMessage } from '../events/handle-message';
import type { ExpenseViewRepository } from '../repositories/expense-view.repository';
import { memoryRepository } from './memory-db';

const hotel = { expenseId: 7, groupId: 1, payerId: 10, amountCents: 9000, beneficiaryIds: [10, 11] };

/** Meme forme que le message envoye par expense-service. */
const message = (type: string, data: unknown) =>
  JSON.stringify({ eventId: 'e-1', type, occurredAt: '2026-12-01T10:00:00.000Z', data });

const created = message('expense.created', hotel);
const deleted = message('expense.deleted', { expenseId: hotel.expenseId });

describe('handleMessage', () => {
  let expenses: ExpenseViewRepository;

  beforeEach(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expenses = await memoryRepository();
  });

  it('expense.created ajoute la depense au groupe', async () => {
    expect(await handleMessage(created, expenses)).toBe('ack');

    expect(await expenses.findByGroup(1)).toEqual([{ payerId: 10, amountCents: 9000, beneficiaryIds: [10, 11] }]);
    expect(await expenses.findByGroup(2)).toEqual([]);
  });

  it('le meme message livre deux fois ne compte qu une fois', async () => {
    await handleMessage(created, expenses);

    expect(await handleMessage(created, expenses)).toBe('ack');
    expect(await expenses.findByGroup(1)).toHaveLength(1);
  });

  it('expense.deleted retire la depense, meme livre deux fois', async () => {
    await handleMessage(created, expenses);

    expect(await handleMessage(deleted, expenses)).toBe('ack');
    expect(await handleMessage(deleted, expenses)).toBe('ack');
    expect(await expenses.findByGroup(1)).toEqual([]);
  });

  it('une suppression recue avant la creation : la depense ne revient pas', async () => {
    await handleMessage(deleted, expenses);
    await handleMessage(created, expenses);

    expect(await expenses.findByGroup(1)).toEqual([]);
  });

  it.each([
    ['JSON invalide', '{"type":'],
    ['type inconnu', message('expense.updated', hotel)],
    ['montant a virgule', message('expense.created', { ...hotel, amountCents: 45.5 })],
    ['aucun beneficiaire', message('expense.created', { ...hotel, beneficiaryIds: [] })],
    ['donnees absentes', JSON.stringify({ type: 'expense.deleted' })],
  ])('rejette sans rien enregistrer : %s', async (_cas, content) => {
    expect(await handleMessage(content, expenses)).toBe('reject');
    expect(await expenses.findByGroup(1)).toEqual([]);
  });

  it('ignore un champ en plus : expense-service peut enrichir ses evenements', async () => {
    expect(await handleMessage(message('expense.created', { ...hotel, label: 'Hotel' }), expenses)).toBe('ack');
  });

  it('base en panne : le message est a retenter, pas perdu', async () => {
    const broken: ExpenseViewRepository = {
      add: async () => {
        throw new Error('connexion refusee');
      },
      markDeleted: async () => {},
      findByGroup: async () => [],
    };

    expect(await handleMessage(created, broken)).toBe('retry');
  });
});
