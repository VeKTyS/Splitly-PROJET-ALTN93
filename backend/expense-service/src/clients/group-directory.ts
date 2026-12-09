import { Agent, fetch, type Response } from 'undici';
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

export interface GroupDirectoryTimeouts {
  /** Temps maximal pour ouvrir la connexion TCP vers group-service. */
  connectTimeoutMs: number;
  /** Temps maximal d'attente de la reponse une fois la connexion ouverte. */
  readTimeoutMs: number;
}

/** Implementation reelle : appel REST a group-service (GET /api/groups/{id}). */
export class HttpGroupDirectory implements GroupDirectory {
  private readonly agent: Agent;

  constructor(
    private readonly baseUrl: string,
    timeouts: GroupDirectoryTimeouts,
  ) {
    // L'Agent porte les reglages reseau des appels vers group-service.
    // headersTimeout : attente du debut de la reponse. bodyTimeout : silence maximal pendant la lecture du corps.
    this.agent = new Agent({
      connect: { timeout: timeouts.connectTimeoutMs },
      headersTimeout: timeouts.readTimeoutMs,
      bodyTimeout: timeouts.readTimeoutMs,
    });
  }

  async getParticipantIds(groupId: number): Promise<number[] | null> {
    let res: Response;
    try {
      // Delais : si group-service est bloque, on repond 503 vite au lieu de faire attendre le client.
      res = await fetch(`${this.baseUrl}/api/groups/${groupId}`, { dispatcher: this.agent });
    } catch (err) {
      throw new GroupServiceUnavailableError(networkErrorCode(err));
    }

    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new GroupServiceUnavailableError(`HTTP ${res.status}`);
    }

    // Reponse 200 mais hors contrat (champ renomme, corps illisible) : on ne peut pas verifier le groupe, donc 503.
    // safeParse et non parse : une ZodError lancee ici serait prise pour une erreur de saisie du client (400).
    let body: unknown;
    try {
      body = await res.json();
    } catch (err) {
      // Deux pannes differentes : un corps qui n'est pas du JSON (SyntaxError) est un probleme de contrat,
      // une lecture interrompue (connexion coupee, delai depasse) est un probleme de reseau.
      throw new GroupServiceUnavailableError(
        err instanceof SyntaxError ? 'reponse hors contrat' : networkErrorCode(err),
      );
    }
    const group = groupResponseSchema.safeParse(body);
    if (!group.success) {
      throw new GroupServiceUnavailableError('reponse hors contrat');
    }
    return group.data.participants.map((p) => p.id);
  }
}

/**
 * Code de l'erreur reseau (ECONNREFUSED, ENOTFOUND, UND_ERR_CONNECT_TIMEOUT...).
 * fetch l'enveloppe dans un TypeError generique : le vrai code est dans la chaine des "cause".
 * On ne renvoie que le code, jamais le message : il peut contenir l'adresse appelee.
 */
function networkErrorCode(err: unknown): string {
  let current = err;
  // 5 niveaux suffisent largement, et la borne evite de tourner en rond sur une chaine circulaire.
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    if ('code' in current && typeof current.code === 'string') {
      return current.code;
    }
    current = current.cause;
  }
  return 'erreur reseau inconnue';
}
