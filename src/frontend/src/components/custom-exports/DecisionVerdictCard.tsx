import { useState } from 'react'
import { Alert, Badge, Box, Button, Collapse, Code, Group, Paper, Stack, Text } from '@mantine/core'
import { ShieldAlert, AlertTriangle, Code as CodeIcon } from 'lucide-react'
import type { CustomExportSpec, CustomExportVerdict } from '@powerlifting/types'

interface DecisionVerdictCardProps {
  verdict: CustomExportVerdict | null
  spec: CustomExportSpec | null
  applying: boolean
  onApplySpec: (spec: CustomExportSpec) => void
}

export function DecisionVerdictCard({ verdict, spec, applying, onApplySpec }: DecisionVerdictCardProps) {
  const [specOpen, setSpecOpen] = useState(false)

  if (!verdict) return null

  return (
    <Paper withBorder p="md" className="if-card">
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap">
          <Group gap="sm">
            <AlertTriangle size={18} />
            <Text fw={600}>Decision AI verdict</Text>
          </Group>
          <Badge size="xs" color={verdict.valid ? 'green' : 'red'} variant={verdict.valid ? 'light' : 'filled'}>
            {verdict.valid ? 'Valid' : 'Needs changes'}
          </Badge>
          <Badge size="xs" variant="light" color="blue">
            Confidence: {verdict.confidence}
          </Badge>
        </Group>

        {verdict.blockers.length > 0 && (
          <Stack gap="xs">
            <Text fw={500} fz="sm" c="red">Blockers</Text>
            {verdict.blockers.map((blocker, idx) => (
              <Alert key={idx} color="red" variant="light" withCloseButton onClose={() => {}}>
                <Text fz="xs">{blocker}</Text>
              </Alert>
            ))}
          </Stack>
        )}

        {verdict.warnings.length > 0 && (
          <Stack gap="xs">
            <Text fw={500} fz="sm" c="orange">Warnings</Text>
            {verdict.warnings.map((warning, idx) => (
              <Alert key={idx} color="yellow" variant="light" withCloseButton onClose={() => {}}>
                <Text fz="xs">{warning}</Text>
              </Alert>
            ))}
          </Stack>
        )}

        {verdict.spec?.protected_ranges.length && (
          <Stack gap="xs">
            <Group justify="space-between" wrap="nowrap">
              <Text fw={500} fz="sm">Protected formula ranges</Text>
              <Badge size="xs" variant="light" color="gray">
                {verdict.spec.protected_ranges.length}
              </Badge>
            </Group>
            <Stack gap={0}>
              {verdict.spec.protected_ranges.map((range, idx) => (
                <Group key={idx} wrap="nowrap" style={{ borderBottom: '1px solid var(--border-subtle)', padding: '2px 0' }}>
                  <Text fz="xs" fw={500} style={{ minWidth: 100 }}>
                    {range.sheet}
                  </Text>
                  <Text fz="xs" c="dimmed" style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {range.range}
                  </Text>
                  <Text fz="xs" c="dimmed">
                    {range.reason}
                  </Text>
                </Group>
              ))}
            </Stack>
          </Stack>
        )}

        {spec && (
          <Stack gap="xs">
            <Group justify="space-between" wrap="nowrap">
              <Button
                size="xs"
                variant="outline"
                leftSection={<CodeIcon size={14} />}
                onClick={() => setSpecOpen(!specOpen)}
              >
                {specOpen ? 'Hide compiled spec' : 'Show compiled spec'}
              </Button>
              <Button
                size="xs"
                color="teal"
                disabled={applying || !verdict.valid}
                loading={applying}
                leftSection={<AlertTriangle size={14} />}
                onClick={() => onApplySpec(spec)}
              >
                Apply compiled spec
              </Button>
            </Group>
            <Collapse expanded={specOpen}>
              <Paper withBorder p="xs" radius="sm">
                <Code fz="xs">{JSON.stringify(spec, null, 2)}</Code>
              </Paper>
            </Collapse>
          </Stack>
        )}
      </Stack>
    </Paper>
  )
}
