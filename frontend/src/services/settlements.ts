import type { Settlement } from '../types'
import { formatCents } from './money'

/** Une phrase par remboursement, adressee a la personne choisie dans « Je suis… » quand elle est concernee. */
export function settlementText(
  settlement: Settlement,
  me: number | null,
  nameOf: (participantId: number) => string,
  currency: string,
): string {
  const { fromParticipantId: from, toParticipantId: to } = settlement
  const amount = formatCents(settlement.amountCents, currency)
  if (from === me) {
    return `Tu dois ${amount} à ${nameOf(to)}`
  }
  if (to === me) {
    return `${nameOf(from)} te doit ${amount}`
  }
  return `${nameOf(from)} doit ${amount} à ${nameOf(to)}`
}
