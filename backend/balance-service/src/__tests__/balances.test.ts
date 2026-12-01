import { describe, expect, it } from 'vitest';
import { type Balance, computeBalances, computeSettlements, type SharedExpense, splitAmount } from '../domain/balances';

const sum = (balances: Balance[]) => balances.reduce((total, b) => total + b.balanceCents, 0);

/** Applique les remboursements : celui qui paie remonte, celui qui recoit redescend. */
function applySettlements(balances: Balance[]) {
  const result = new Map(balances.map((b) => [b.participantId, b.balanceCents]));
  for (const s of computeSettlements(balances)) {
    result.set(s.fromParticipantId, result.get(s.fromParticipantId)! + s.amountCents);
    result.set(s.toParticipantId, result.get(s.toParticipantId)! - s.amountCents);
  }
  return [...result.values()];
}

/** Generateur pseudo-aleatoire a graine fixe : les memes cas a chaque lancement, donc pas de test instable. */
function seededRandom(seed: number) {
  let state = seed;
  return (max: number) => {
    state = (state * 48271) % 2147483647;
    return state % max;
  };
}

describe('splitAmount (RG2)', () => {
  it('donne les centimes restants aux plus petits ids, quel que soit l ordre recu', () => {
    expect([...splitAmount(1000, [3, 1, 2])]).toEqual([
      [1, 334],
      [2, 333],
      [3, 333],
    ]);
  });

  it('gere un montant plus petit que le nombre de beneficiaires', () => {
    expect([...splitAmount(2, [1, 2, 3]).values()]).toEqual([1, 1, 0]);
  });
});

describe('computeBalances et computeSettlements', () => {
  it('scenario de demo : hotel 90 pour tous, restaurant 45 pour Bob et Chloe', () => {
    const balances = computeBalances([
      { payerId: 1, amountCents: 9000, beneficiaryIds: [1, 2, 3] },
      { payerId: 2, amountCents: 4500, beneficiaryIds: [2, 3] },
    ]);

    expect(balances).toEqual([
      { participantId: 1, balanceCents: 6000 },
      { participantId: 2, balanceCents: -750 },
      { participantId: 3, balanceCents: -5250 },
    ]);
    expect(computeSettlements(balances)).toEqual([
      { fromParticipantId: 3, toParticipantId: 1, amountCents: 5250 },
      { fromParticipantId: 2, toParticipantId: 1, amountCents: 750 },
    ]);
  });

  it('un payeur qui n est pas beneficiaire recupere tout', () => {
    expect(computeBalances([{ payerId: 1, amountCents: 1000, beneficiaryIds: [2] }])).toEqual([
      { participantId: 1, balanceCents: 1000 },
      { participantId: 2, balanceCents: -1000 },
    ]);
  });

  it('aucune depense : rien a rembourser', () => {
    expect(computeBalances([])).toEqual([]);
    expect(computeSettlements([])).toEqual([]);
  });

  it('200 groupes tires au hasard : somme nulle (RG5), tout revient a 0, n - 1 remboursements au plus', () => {
    const random = seededRandom(2026);
    for (let i = 0; i < 200; i++) {
      const people = Array.from({ length: 2 + random(7) }, (_, index) => index + 1);
      const expenses: SharedExpense[] = Array.from({ length: 1 + random(15) }, () => {
        const picked = people.filter(() => random(2) === 0);
        return {
          payerId: people[random(people.length)],
          amountCents: 1 + random(100_000),
          beneficiaryIds: picked.length > 0 ? picked : people,
        };
      });

      const balances = computeBalances(expenses);

      expect(sum(balances)).toBe(0);
      expect(applySettlements(balances).every((cents) => cents === 0)).toBe(true);
      expect(computeSettlements(balances).length).toBeLessThanOrEqual(balances.length - 1);
    }
  });
});
