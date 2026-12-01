import { Alert, Button, List, ListItem, ListItemText, Paper, Typography } from '@mui/material'
import { useEffect, useState } from 'react'
import { api } from '../services/api'
import { formatSignedCents } from '../services/money'
import { settlementText } from '../services/settlements'
import type { BalanceSummary, Group } from '../types'

/**
 * Les soldes sont calcules juste APRES l'enregistrement d'une depense, quand l'evenement arrive a balance-service.
 * On les relit donc regulierement : l'affichage se met a jour seul, meme si un autre navigateur a fait le changement.
 */
const REFRESH_MS = 2000

export default function Balances({ group, me }: { group: Group; me: number | null }) {
  const [summary, setSummary] = useState<BalanceSummary | null>(null) // null = en cours de chargement
  const [unavailable, setUnavailable] = useState(false)
  const [showDetail, setShowDetail] = useState(false)

  useEffect(() => {
    let cancelled = false // evite d'ecrire l'etat d'une page deja quittee
    let timer: ReturnType<typeof setTimeout> | undefined

    async function refresh() {
      try {
        const latest = await api.getBalances(group.id)
        if (!cancelled) {
          setSummary(latest)
          setUnavailable(false)
        }
      } catch {
        if (!cancelled) {
          setUnavailable(true)
        }
      }
      // On attend la reponse avant de programmer la suite : deux lectures ne se croisent jamais.
      if (!cancelled) {
        timer = setTimeout(refresh, REFRESH_MS)
      }
    }

    void refresh()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [group.id])

  const names = new Map(group.participants.map((p) => [p.id, p.name]))
  const nameOf = (id: number) => names.get(id) ?? 'Ancien participant'

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
        Qui doit combien ?
      </Typography>

      {unavailable ? (
        // On n'affiche pas d'anciens montants : ils pourraient etre faux.
        <Alert severity="info" sx={{ mt: 1 }}>
          Les soldes ne sont pas disponibles pour le moment. Ils reviendront tout seuls.
        </Alert>
      ) : (
        summary && (
          <>
            {summary.settlements.length === 0 ? (
              <Typography color="text.secondary" sx={{ my: 1 }}>
                {summary.balances.length === 0
                  ? 'Ajoute une dépense pour voir qui doit combien.'
                  : 'Tout est équilibré, personne ne doit rien.'}
              </Typography>
            ) : (
              <List dense>
                {summary.settlements.map((s) => (
                  <ListItem key={`${s.fromParticipantId}-${s.toParticipantId}`} divider>
                    <ListItemText primary={settlementText(s, me, nameOf, group.currency)} />
                  </ListItem>
                ))}
              </List>
            )}

            {summary.balances.length > 0 && (
              <Button size="small" aria-expanded={showDetail} onClick={() => setShowDetail(!showDetail)}>
                {showDetail ? 'Masquer le détail' : 'Voir le solde de chacun'}
              </Button>
            )}

            {showDetail && (
              <List dense>
                {summary.balances.map((b) => (
                  <ListItem key={b.participantId}>
                    <ListItemText primary={nameOf(b.participantId)} />
                    {/* Le signe + ou - dit la meme chose que la couleur, pour qui ne la distingue pas. */}
                    <Typography
                      sx={{
                        fontWeight: 600,
                        color:
                          b.balanceCents > 0 ? 'success.main' : b.balanceCents < 0 ? 'error.main' : 'text.secondary',
                      }}
                    >
                      {formatSignedCents(b.balanceCents, group.currency)}
                    </Typography>
                  </ListItem>
                ))}
              </List>
            )}
          </>
        )
      )}
    </Paper>
  )
}
