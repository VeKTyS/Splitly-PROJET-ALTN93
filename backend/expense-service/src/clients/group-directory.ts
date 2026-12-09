import { z } from 'zod';
import { GroupServiceUnavailableError } from '../lib/errors';

/**
 * Contrat de GET /api/groups/{id}, vu depuis expense-service : seulement ce qu'on lit vraiment.
 * Les autres champs (name, currency, inviteCode...) sont ignores : group-service peut en ajouter sans nous casser.
 */
const groupResponseSchema = z.object({
  participants: z.array(z.object({ id: z.number().int().positive() })),
});

export type GroupResponse = z.infer<typeof groupResponseSchema>;

/**
 * Ce dont expense-service a besoin de group-service : les participants d'un groupe.
 * C'est une interface pour que les tests du service metier n'aient pas besoin d'un vrai group-service.
 */
export interface GroupDirectory {
  /** Ids des participants du groupe, ou null si le groupe n'existe pas. */
  getParticipantIds(groupId: number): Promise<number[] | null>;
}

const TIMEOUT_MS = 2000;

/** Implementation reelle : appel REST a group-service (GET /api/groups/{id}). */
export class HttpGroupDirectory implements GroupDirectory {
  constructor(private readonly baseUrl: string) {}

  async getParticipantIds(groupId: number): Promise<number[] | null> {
    let res: Response;
    try {
      // Timeout : si group-service est bloque, on repond 503 vite au lieu de faire attendre le client.
      res = await fetch(`${this.baseUrl}/api/groups/${groupId}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new GroupServiceUnavailableError();
    }

    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new GroupServiceUnavailableError();
    }

    // Reponse 200 mais hors contrat (champ renomme, corps illisible) : on ne peut pas verifier le groupe, donc 503.
    // safeParse et non parse : une ZodError lancee ici serait prise pour une erreur de saisie du client (400).
    const body: unknown = await res.json().catch(() => undefined);
    const group = groupResponseSchema.safeParse(body);
    if (!group.success) {
      throw new GroupServiceUnavailableError();
    }
    return group.data.participants.map((p) => p.id);
  }
}
