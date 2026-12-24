import { Alert, Badge, Button, Group, Modal, Paper, Stack, Text } from '@mantine/core'
import { AlertTriangle } from 'lucide-react'
import type { E1rmOutlier } from '@/utils/e1rmPlausibility'
import { formatDisplayWeight } from '@/utils/units'

interface E1rmPlausibilityModalProps {
  outliers: E1rmOutlier[]
  unit: 'kg' | 'lb'
  onEdit: () => void
  onConfirm: () => void
}

export default function E1rmPlausibilityModal({
  outliers,
  unit,
  onEdit,
  onConfirm,
}: E1rmPlausibilityModalProps) {
  return (
    <Modal
      opened={outliers.length > 0}
      onClose={onEdit}
      title="Check unusually high set"
      centered
      size="lg"
      data-testid="e1rm-plausibility-modal"
    >
      <Stack gap="md">
        <Alert icon={<AlertTriangle size={16} />} color="orange" variant="light">
          {outliers.length === 1
            ? 'This completed working set implies an e1RM more than 15% above your recent baseline or current max. Double-check units or typos before saving.'
            : `${outliers.length} completed working sets imply an e1RM more than 15% above your recent baseline or current max. Double-check units or typos before saving.`}
        </Alert>

        <Stack gap="xs">
          {outliers.map((item) => {
            const rpeLabel = item.rpeAssumed ? 'RPE 10 assumed' : `RPE ${item.rpe}`
            return (
              <Paper key={`${item.exerciseIndex}-${item.setIndex}`} withBorder p="sm" radius="md">
                <Group justify="space-between" align="flex-start" wrap="wrap" gap="xs">
                  <Stack gap={2}>
                    <Text fw={600} size="sm">
                      {item.exerciseName} — Set {item.setIndex + 1}
                    </Text>
                    <Text size="sm" ff="monospace">
                      {formatDisplayWeight(item.weightKg, unit)} {unit} × {item.reps} @ {rpeLabel}
                    </Text>
                  </Stack>
                  <Badge color="orange" variant="filled">
                    +{item.jumpPct.toFixed(1)}%
                  </Badge>
                </Group>
                <Group gap="lg" mt={6} wrap="wrap">
                  <Text size="xs" c="dimmed">
                    Implied e1RM: <Text span fw={600} c="var(--mantine-color-text)">{formatDisplayWeight(item.impliedE1rmKg, unit)} {unit}</Text>
                  </Text>
                  <Text size="xs" c="dimmed">
                    Reference max: <Text span fw={600} c="var(--mantine-color-text)">{formatDisplayWeight(item.referenceMaxKg, unit)} {unit}</Text>
                  </Text>
                </Group>
              </Paper>
            )
          })}
        </Stack>

        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onEdit} data-testid="e1rm-plausibility-edit">
            Edit set
          </Button>
          <Button color="orange" onClick={onConfirm} data-testid="e1rm-plausibility-confirm">
            Confirm &amp; save
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
