/** 404 : la ressource demandee n'existe pas. */
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

/** 409 : la requete est bien formee, mais viole une regle metier (ex. RG3 : payeur hors du groupe). */
export class RuleViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RuleViolationError';
  }
}

/**
 * 503 : group-service ne repond pas, on ne peut pas verifier la depense.
 * reason est la cause technique (ECONNREFUSED, HTTP 500...) : pour les journaux, jamais pour le client.
 */
export class GroupServiceUnavailableError extends Error {
  constructor(readonly reason: string) {
    super('group-service est injoignable');
    this.name = 'GroupServiceUnavailableError';
  }
}

/** 503 : le broker d'evenements ne repond pas, on refuse d'ecrire plutot que de fausser les soldes. */
export class EventBusUnavailableError extends Error {
  constructor() {
    super("le broker d'evenements est injoignable");
    this.name = 'EventBusUnavailableError';
  }
}
