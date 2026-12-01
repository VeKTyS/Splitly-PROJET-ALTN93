/** Ce qu'il faut connaitre d'une depense pour calculer les soldes. */
export interface SharedExpense {
  payerId: number;
  amountCents: number;
  beneficiaryIds: number[];
}

export interface Balance {
  participantId: number;
  balanceCents: number; // positif : on lui doit ; negatif : il doit
}

export interface Settlement {
  fromParticipantId: number;
  toParticipantId: number;
  amountCents: number;
}

/**
 * RG2 : parts egales, les centimes restants vont aux premiers beneficiaires par id croissant.
 * Exemple : 10,00 entre 3 personnes = 3,34 + 3,33 + 3,33.
 */
export function splitAmount(amountCents: number, beneficiaryIds: number[]): Map<number, number> {
  const ids = [...beneficiaryIds].sort((a, b) => a - b);
  const base = Math.floor(amountCents / ids.length);
  const remainder = amountCents % ids.length;
  return new Map(ids.map((id, i) => [id, base + (i < remainder ? 1 : 0)]));
}

/** Le payeur gagne le montant, chaque beneficiaire perd sa part. La somme vaut donc toujours 0 (RG5). */
export function computeBalances(expenses: SharedExpense[]): Balance[] {
  const totals = new Map<number, number>();
  const add = (id: number, cents: number) => totals.set(id, (totals.get(id) ?? 0) + cents);

  for (const expense of expenses) {
    add(expense.payerId, expense.amountCents);
    for (const [id, share] of splitAmount(expense.amountCents, expense.beneficiaryIds)) {
      add(id, -share);
    }
  }

  return [...totals]
    .map(([participantId, balanceCents]) => ({ participantId, balanceCents }))
    .sort((a, b) => a.participantId - b.participantId);
}

/**
 * Algorithme glouton : le plus gros debiteur rembourse le plus gros crediteur, jusqu'a ce que tout soit a 0.
 * Chaque remboursement solde au moins une personne, et le dernier en solde deux : n - 1 remboursements au plus.
 */
export function computeSettlements(balances: Balance[]): Settlement[] {
  const creditors = balances.filter((b) => b.balanceCents > 0).map((b) => ({ ...b }));
  const debtors = balances
    .filter((b) => b.balanceCents < 0)
    .map((b) => ({ ...b, balanceCents: Math.abs(b.balanceCents) }));
  // A montant egal, l'id le plus petit passe en premier : le resultat est toujours le meme.
  const biggestFirst = (a: Balance, b: Balance) => b.balanceCents - a.balanceCents || a.participantId - b.participantId;
  const settlements: Settlement[] = [];

  while (creditors.length > 0 && debtors.length > 0) {
    creditors.sort(biggestFirst);
    debtors.sort(biggestFirst);
    const [creditor] = creditors;
    const [debtor] = debtors;
    const amountCents = Math.min(creditor.balanceCents, debtor.balanceCents);

    settlements.push({
      fromParticipantId: debtor.participantId,
      toParticipantId: creditor.participantId,
      amountCents,
    });

    creditor.balanceCents -= amountCents;
    debtor.balanceCents -= amountCents;
    if (creditor.balanceCents === 0) {
      creditors.shift();
    }
    if (debtor.balanceCents === 0) {
      debtors.shift();
    }
  }
  return settlements;
}
