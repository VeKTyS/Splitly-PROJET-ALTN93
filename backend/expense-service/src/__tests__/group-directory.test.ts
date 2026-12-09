import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpGroupDirectory } from '../clients/group-directory';
import { GroupServiceUnavailableError } from '../lib/errors';

/**
 * Test d'integration du lien entre services : un vrai serveur HTTP local joue group-service,
 * et HttpGroupDirectory l'appelle avec le vrai fetch. Les reponses imitent celles de group-service.
 */
const TIMEOUTS = { connectTimeoutMs: 1000, readTimeoutMs: 1000 };

describe('HttpGroupDirectory', () => {
  let server: Server;
  let baseUrl: string;
  /** Adresse ou plus rien n'ecoute : un serveur ouvert puis ferme, donc un port libre a coup sur. */
  let closedUrl: string;
  /** Ce que le faux group-service a recu, sous la forme "METHODE url". */
  const requests: string[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      requests.push(`${req.method} ${req.url}`);
      if (req.url === '/api/groups/1') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        // Reponse complete, telle que group-service la renvoie vraiment.
        res.end(
          JSON.stringify({
            id: 1,
            name: 'Lyon',
            currency: 'EUR',
            inviteCode: 'ABCDEF',
            createdAt: '2026-12-09T10:00:00.000Z',
            participants: [
              { id: 10, name: 'Alice' },
              { id: 11, name: 'Bob' },
            ],
          }),
        );
      } else if (req.url === '/api/groups/70') {
        // Hors contrat : le champ "participants" a ete renomme.
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 70, name: 'Lyon', members: [{ id: 10, name: 'Alice' }] }));
      } else if (req.url === '/api/groups/71') {
        // Hors contrat : 200, mais le corps n'est pas du JSON.
        res.writeHead(200, { 'Content-Type': 'text/html' }).end('<html>proxy</html>');
      } else if (req.url === '/api/groups/80') {
        // Lent : repond correctement, mais apres 2,3 s.
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ participants: [{ id: 10 }] }));
        }, 2300);
      } else if (req.url === '/api/groups/81') {
        // Muet : accepte la connexion et ne repond jamais.
      } else if (req.url === '/api/groups/72') {
        // Panne reseau en pleine reponse : 200 annonce, puis la connexion est coupee au milieu du corps.
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': '100' });
        res.write('{"partici', () => req.socket.destroy());
      } else if (req.url === '/api/groups/500') {
        res.writeHead(500).end();
      } else if (req.url === '/api/groups/503') {
        res.writeHead(503).end();
      } else {
        res.writeHead(404, { 'Content-Type': 'application/problem+json' }).end('{"status":404}');
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    closedUrl = `http://127.0.0.1:${(closed.address() as AddressInfo).port}`;
    await new Promise((resolve) => closed.close(resolve));
  });

  afterAll(() => {
    server.closeAllConnections(); // sinon la requete restee sans reponse (groupe 81) garde le serveur ouvert
    server.close();
  });

  it('appelle GET /api/groups/{id} et renvoie les ids des participants', async () => {
    const ids = await new HttpGroupDirectory(baseUrl, TIMEOUTS).getParticipantIds(1);

    expect(ids).toEqual([10, 11]);
    expect(requests).toContain('GET /api/groups/1');
  });

  it('renvoie null quand group-service repond 404 (groupe inexistant)', async () => {
    expect(await new HttpGroupDirectory(baseUrl, TIMEOUTS).getParticipantIds(2)).toBeNull();
  });

  it.each([500, 503])('group-service repond HTTP %i -> GroupServiceUnavailableError', async (status) => {
    await expect(new HttpGroupDirectory(baseUrl, TIMEOUTS).getParticipantIds(status)).rejects.toBeInstanceOf(
      GroupServiceUnavailableError,
    );
  });

  // La cause sert au diagnostic dans les journaux : une panne differente doit donner une cause differente.
  it.each([
    ['erreur HTTP', () => new HttpGroupDirectory(baseUrl, TIMEOUTS).getParticipantIds(500), 'HTTP 500'],
    ['service indisponible', () => new HttpGroupDirectory(baseUrl, TIMEOUTS).getParticipantIds(503), 'HTTP 503'],
    [
      'reponse hors contrat',
      () => new HttpGroupDirectory(baseUrl, TIMEOUTS).getParticipantIds(70),
      'reponse hors contrat',
    ],
    [
      'delai de lecture depasse',
      () => new HttpGroupDirectory(baseUrl, { connectTimeoutMs: 1000, readTimeoutMs: 200 }).getParticipantIds(81),
      'UND_ERR_HEADERS_TIMEOUT',
    ],
    ['connexion refusee', () => new HttpGroupDirectory(closedUrl, TIMEOUTS).getParticipantIds(1), 'ECONNREFUSED'],
    [
      'nom de machine inconnu',
      () => new HttpGroupDirectory('http://group-service.invalid:8080', TIMEOUTS).getParticipantIds(1),
      'ENOTFOUND',
    ],
  ])('cause de la panne : %s', async (_cas, call, reason) => {
    await expect(call()).rejects.toMatchObject({ reason });
  });

  it.each([
    ['champ participants renomme', 70],
    ["corps qui n'est pas du JSON", 71],
  ])('reponse 200 hors contrat (%s) -> GroupServiceUnavailableError', async (_cas, groupId) => {
    await expect(new HttpGroupDirectory(baseUrl, TIMEOUTS).getParticipantIds(groupId)).rejects.toBeInstanceOf(
      GroupServiceUnavailableError,
    );
  });

  it('delai de lecture regle a 4 s : une reponse qui met 2,3 s est acceptee', async () => {
    const patient = new HttpGroupDirectory(baseUrl, { connectTimeoutMs: 1000, readTimeoutMs: 4000 });

    expect(await patient.getParticipantIds(80)).toEqual([10]);
  });

  it('group-service ne repond pas avant le delai de lecture -> GroupServiceUnavailableError', async () => {
    const impatient = new HttpGroupDirectory(baseUrl, { connectTimeoutMs: 1000, readTimeoutMs: 200 });

    await expect(impatient.getParticipantIds(81)).rejects.toBeInstanceOf(GroupServiceUnavailableError);
  });

  it('connexion coupee au milieu du corps : la cause est reseau, pas "hors contrat"', async () => {
    const call = new HttpGroupDirectory(baseUrl, TIMEOUTS).getParticipantIds(72);

    // Le code exact depend du systeme (coupure vue par undici ou par le noyau).
    await expect(call).rejects.toMatchObject({ reason: expect.stringMatching(/^(UND_ERR_SOCKET|ECONNRESET)$/) });
  });

  it('group-service injoignable -> GroupServiceUnavailableError', async () => {
    await expect(new HttpGroupDirectory(closedUrl, TIMEOUTS).getParticipantIds(1)).rejects.toBeInstanceOf(
      GroupServiceUnavailableError,
    );
  });
});
