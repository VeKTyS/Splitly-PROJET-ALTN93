import { describe, expect, it } from 'vitest'
import { settlementText } from '../settlements'

const names: Record<number, string> = { 1: 'Alice', 2: 'Bob' }
const bobOwesAlice = { fromParticipantId: 2, toParticipantId: 1, amountCents: 1050 }

/** Intl utilise des espaces insecables : on les normalise pour comparer. */
const text = (me: number | null) => settlementText(bobOwesAlice, me, (id) => names[id], 'EUR').replace(/\s/g, ' ')

describe('settlementText', () => {
  it.each([
    ['personne n est choisi', null, 'Bob doit 10,50 € à Alice'],
    ['je ne suis pas concerne', 3, 'Bob doit 10,50 € à Alice'],
    ['c est moi qui dois', 2, 'Tu dois 10,50 € à Alice'],
    ['c est a moi qu on doit', 1, 'Bob te doit 10,50 €'],
  ])('%s', (_cas, me, expected) => {
    expect(text(me)).toBe(expected)
  })
})
