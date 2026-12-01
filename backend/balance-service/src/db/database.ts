import { Pool } from 'pg';
import { newDb } from 'pg-mem';

/**
 * Table de balances_db : notre copie des depenses, remplie par les evenements.
 * - expense_id est l'id donne par expense-service : il sert a reconnaitre un evenement deja recu.
 * - deleted garde la trace d'une suppression. Les autres colonnes sont vides si la suppression arrive en premier.
 */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS expense_view (
    expense_id      integer PRIMARY KEY,
    group_id        integer,
    payer_id        integer,
    amount_cents    integer,
    beneficiary_ids integer[],
    deleted         boolean NOT NULL DEFAULT false
  );
  CREATE INDEX IF NOT EXISTS expense_view_group_id_idx ON expense_view (group_id);
`;

/**
 * Ouvre la base et cree la table si besoin.
 * - DATABASE_URL defini : vrai PostgreSQL (Kubernetes).
 * - sinon : base PostgreSQL simulee en memoire (pg-mem), videe a chaque redemarrage. Sert au dev et aux tests.
 */
export async function openDatabase(databaseUrl?: string): Promise<Pool> {
  let pool: Pool;
  if (databaseUrl) {
    pool = new Pool({ connectionString: databaseUrl });
  } else {
    const { Pool: MemoryPool } = newDb().adapters.createPg();
    pool = new MemoryPool() as Pool;
  }
  await pool.query(SCHEMA);
  return pool;
}
