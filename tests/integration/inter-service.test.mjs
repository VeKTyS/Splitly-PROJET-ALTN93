// Test boite noire du lien expense-service -> group-service.
// Il parle aux conteneurs deja demarres (docker compose up), uniquement par HTTP, comme le ferait le front.
// Bibliotheque standard de Node seulement : aucun npm install n'est necessaire pour le lancer.
// Usage : node scripts/course.mjs integration
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

// 127.0.0.1 et non localhost : Compose ne publie les ports que sur cette adresse,
// et localhost peut aussi designer ::1 (IPv6), ou un autre programme pourrait ecouter.
const GROUP_URL = process.env.GROUP_URL ?? 'http://127.0.0.1:8080';
const EXPENSE_URL = process.env.EXPENSE_URL ?? 'http://127.0.0.1:8081';

/** POST JSON. Renvoie le code HTTP et le corps decode. */
async function post(url, payload) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000), // un service bloque fait echouer le test, il ne le fige pas
  });
  return { status: response.status, body: await response.json() };
}

describe('expense-service -> group-service', () => {
  let group;
  let alice;
  let bob;

  // Aucune donnee n'existe au demarrage (bases en memoire) : le test cree son groupe par l'API de group-service.
  before(async () => {
    const created = await post(`${GROUP_URL}/api/groups`, { name: 'Lyon', currency: 'EUR' });
    assert.equal(created.status, 201, 'creation du groupe sur group-service');
    group = created.body;

    alice = await addParticipant('Alice');
    bob = await addParticipant('Bob');
  });

  async function addParticipant(name) {
    const added = await post(`${GROUP_URL}/api/groups/${group.id}/participants`, { name });
    assert.equal(added.status, 201, `ajout de ${name} sur group-service`);
    return added.body;
  }

  /** Depense valide : Alice paie 90,00 EUR pour Alice et Bob. Chaque test en modifie un champ. */
  const hotel = () => ({
    groupId: group.id,
    label: 'Hotel',
    amountCents: 9000,
    payerId: alice.id,
    beneficiaryIds: [alice.id, bob.id],
    category: 'logement',
    date: '2026-12-09',
  });

  it('groupe connu : 201, avec le montant, le groupe et les beneficiaires', async () => {
    const { status, body } = await post(`${EXPENSE_URL}/api/expenses`, hotel());

    assert.equal(status, 201);
    assert.equal(body.amountCents, 9000);
    assert.equal(body.groupId, group.id);
    assert.deepEqual(body.beneficiaryIds, [alice.id, bob.id]);
  });

  it('groupe inconnu : 404', async () => {
    // expense-service ne connait aucun groupe : ce 404 prouve que la question est bien posee a group-service.
    const { status } = await post(`${EXPENSE_URL}/api/expenses`, { ...hotel(), groupId: group.id + 999_999 });

    assert.equal(status, 404);
  });

  it('payeur hors du groupe : 409', async () => {
    // Seul group-service sait qui est dans le groupe : ce refus prouve que sa reponse est lue et utilisee.
    const stranger = Math.max(alice.id, bob.id) + 999_999;
    const { status } = await post(`${EXPENSE_URL}/api/expenses`, { ...hotel(), payerId: stranger });

    assert.equal(status, 409);
  });

  it('montant nul : 400', async () => {
    const { status } = await post(`${EXPENSE_URL}/api/expenses`, { ...hotel(), amountCents: 0 });

    assert.equal(status, 400);
  });
});
