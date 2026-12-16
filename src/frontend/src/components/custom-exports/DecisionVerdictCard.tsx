import { useState } from 'react'
import { Alert, Badge, Button, Code, Collapse, Group, Paper, Stack, Text } from '@mantine/core'
import { AlertTriangle, Code as CodeIcon, ShieldCheck } from 'lucide-react'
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
        <Group justify="space-between" wrap="wrap" gap="sm">
          <Group gap="xs" wrap="nowrap">
            {verdict.valid ? <ShieldCheck size={18} /> : <AlertTriangle size={18} />}
            <Text fw={600}>Decision AI verdict</Text>
          </Group>
          <Group gap="xs" wrap="wrap">
            <Badge size="sm" variant="light" color={verdict.valid ? 'teal' : 'red'}>
              {verdict.valid ? 'Valid' : 'Needs changes'}
            </Badge>
            <Badge size="sm" variant="light" color="gray">
              Confidence: {verdict.confidence}
            </Badge>
          </Group>
        </Group>

        {verdict.blockers.length > 0 && (
          <Stack gap="xs">
            <Text fw={500} fz="sm" c="red">
              Blockers
            </Text>
            {verdict.blockers.map((blocker, idx) => (
              <Alert key={idx} color="red" variant="light">
                <Text fz="xs" style={{ overflowWrap: 'anywhere' }}>
                  {blocker}
                </Text>
              </Alert>
            ))}
          </Stack>
        )}

        {verdict.warnings.length > 0 && (
          <Stack gap="xs">
            <Text fw={500} fz="sm" c="orange">
              Warnings
            </Text>
            {verdict.warnings.map((warning, idx) => (
              <Alert key={idx} color="yellow" variant="light">
                <Text fz="xs" style={{ overflowWrap: 'anywhere' }}>
                  {warning}
                </Text>
              </Alert>
            ))}
          </Stack>
        )}

        {verdict.spec && verdict.spec.protected_ranges.length > 0 && (
          <Stack gap="xs">
            <Group justify="space-between" wrap="nowrap">
              <Text fw={500} fz="sm">
                Protected formula ranges
              </Text>
              <Badge size="xs" variant="light" color="gray">
                {verdict.spec.protected_ranges.length}
              </Badge>
            </Group>
            <Stack gap={0}>
              {verdict.spec.protected_ranges.map((range, idx) => (
                <Group
                  key={idx}
                  justify="space-between"
                  align="flex-start"
                  wrap="wrap"
                  gap="xs"
                  py={4}
                  style={{ borderBottom: '0.5px solid var(--border-subtle)' }}
                >
                  <Text fz="xs" fw={500}>
                    {range.sheet}
                  </Text>
                  <Text fz="xs" c="dimmed" style={{ fontFamily: 'var(--font-mono, monospace)' }}>
                    {range.range}
                  </Text>
                  <Text fz="xs" c="dimmed" style={{ overflowWrap: 'anywhere' }}>
                    {range.reason}
                  </Text>
                </Group>
              ))}
            </Stack>
          </Stack>
        )}

        {spec && (
          <Stack gap="xs">
            <Group justify="space-between" wrap="wrap" gap="xs">
              <Button
                size="xs"
                variant="default"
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
                onClick={() => onApplySpec(spec)}
              >
                Apply compiled spec
              </Button>
            </Group>
            <Collapse expanded={specOpen}>
              <Paper withBorder p="sm" radius="sm" style={{ overflowX: 'auto' }}>
                <Code fz="xs" block>
                  {JSON.stringify(spec, null, 2)}
                </Code>
              </Paper>
            </Collapse>
          </Stack>
        )}
      </Stack>
    </Paper>
  )
}

