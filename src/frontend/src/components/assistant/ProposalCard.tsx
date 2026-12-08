import { useState } from 'react'
import { Stack, Group, Paper, Text, Badge, Checkbox, Code } from '@mantine/core'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { useTranslation } from 'react-i18next'
import { approveProposal, errorMessage, rejectProposal, type AssistantProposal } from '@/api/assistant'

const wrapText = { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word' } as const

function formatDiff(diff: unknown): string {
  if (typeof diff === 'string') return diff
  return JSON.stringify(diff, null, 2)
}

function stateColor(state: string) {
  switch (state) {
    case 'pending':
      return 'yellow'
    case 'committed':
    case 'applied':
      return 'green'
    case 'failed':
    case 'stale':
      return 'red'
  }
  return 'gray'
}

export default function ProposalCard({ proposal, readOnly, onChange }: { proposal: AssistantProposal; readOnly?: boolean; onChange: (next: AssistantProposal) => void }) {
  const { t } = useTranslation()
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = proposal.state === 'pending'

  const labelForState = (state: string) => {
    if (state === 'committed' || state === 'applied') return t('assistant.state.applied')
    if (state === 'rejected') return t('assistant.state.rejected')
    if (state === 'failed' || state === 'stale') return t('assistant.state.failed')
    return state
  }

  const decide = async (approve: boolean) => {
    setBusy(true)
    setError(null)
    try {
      onChange(approve ? await approveProposal(proposal.id, proposal.destructive ? proposal.target_id : undefined) : await rejectProposal(proposal.id))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Paper withBorder p="sm" radius="md">
      <Stack gap="xs">
        <Group justify="space-between" wrap="nowrap">
          <Text size="sm" fw={600}>{proposal.summary || proposal.operation}</Text>
          <Group gap={4} wrap="nowrap">
            {proposal.destructive && <Badge color="red" variant="light">{t('assistant.destructiveBadge')}</Badge>}
            <Badge color={stateColor(proposal.state)} variant="light">{labelForState(proposal.state)}</Badge>
          </Group>
        </Group>
        <Code block style={{ ...wrapText, maxHeight: '40dvh', overflowY: 'auto', overflowX: 'hidden' }}>{formatDiff(proposal.diff)}</Code>
        {pending && proposal.destructive && (
          <Checkbox
            checked={confirmed}
            onChange={(event) => setConfirmed(event.currentTarget.checked)}
            label={t('assistant.destructiveConfirm', { target: proposal.target_id })}
          />
        )}
        {(proposal.state === 'failed' || proposal.state === 'stale') && (
          <Stack gap={2}>
            <Text size="sm" fw={600} c="red">{t('assistant.writeFailed')}</Text>
            {proposal.commit_error && <Text size="xs" c="red" style={wrapText}>{proposal.commit_error}</Text>}
          </Stack>
        )}
        {error && <Text size="xs" c="red">{error}</Text>}
        {pending && (
          <Group gap="xs">
            <Button size="sm" color={proposal.destructive ? 'danger' : 'primary'} loading={busy} disabled={readOnly || (proposal.destructive && !confirmed)} onClick={() => decide(true)}>
              {t('assistant.approve')}
            </Button>
            <Button size="sm" color="secondary" variant="outline" disabled={busy || readOnly} onClick={() => decide(false)}>
              {t('assistant.reject')}
            </Button>
          </Group>
        )}
      </Stack>
    </Paper>
  )
}
