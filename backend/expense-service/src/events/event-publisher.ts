/**
 * Les evenements annonces par expense-service. Un evenement decrit un fait passe : "une depense a ete creee".
 * On n'y met que ce qui sert a calculer les soldes : ni libelle, ni categorie, ni date.
 */
export type ExpenseEvent =
  | {
      type: 'expense.created';
      data: {
        expenseId: number;
        groupId: number;
        payerId: number;
        amountCents: number;
        beneficiaryIds: number[];
      };
    }
  | { type: 'expense.deleted'; data: { expenseId: number } };

/** Le service metier ne connait que cette interface, pas RabbitMQ. */
export interface EventPublisher {
  /** Leve EventBusUnavailableError si on ne peut pas publier. A appeler AVANT d'ecrire en base. */
  assertAvailable(): void;
  /** Resolue quand l'evenement est accepte par le broker. */
  publish(event: ExpenseEvent): Promise<void>;
  close(): Promise<void>;
}

/** Utilise quand RABBITMQ_URL n'est pas defini : les depenses marchent, mais personne n'est prevenu. */
export class NoEventPublisher implements EventPublisher {
  assertAvailable() {}

  async publish() {}

  async close() {}
}
