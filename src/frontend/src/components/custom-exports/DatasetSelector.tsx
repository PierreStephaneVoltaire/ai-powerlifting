import { useState } from 'react'
import { Checkbox, Group, NumberInput, Paper, SimpleGrid, Stack, Switch, Text } from '@mantine/core'
import { Database, Droplets, File, Pill, Scale } from 'lucide-react'
import type { CustomExportDatasets } from '@powerlifting/types'

interface DatasetSelectorProps {
  datasets: CustomExportDatasets
  onDatasetsChange: (next: CustomExportDatasets) => void
  blockStart: number | null
  blockEnd: number | null
  onBlockRangeChange: (start: number | null, end: number | null) => void
}

const DATASET_OPTIONS: Array<{
  key: keyof CustomExportDatasets
  label: string
  icon: React.ComponentType<{ size?: number | string; style?: Record<string, unknown> }>
  description: string
}> = [
  {
    key: 'sessions',
    label: 'Sessions',
    icon: Database,
    description: 'Required training session data',
  },
  {
    key: 'biometrics',
    label: 'Biometrics / Wellness',
    icon: Scale,
    description: 'Sleep, soreness, mood, stress, energy',
  },
  {
    key: 'supplements',
    label: 'Supplements',
    icon: Pill,
    description: 'Supplement phases and doses',
  },
  {
    key: 'logs',
    label: 'Block & Diet Logs',
    icon: File,
    description: 'Block notes and diet notes',
  },
  {
    key: 'weight_log',
    label: 'Weight Log',
    icon: Droplets,
    description: 'Session bodyweight and weigh-in entries',
  },
]

export function DatasetSelector({
  datasets,
  onDatasetsChange,
  blockStart,
  blockEnd,
  onBlockRangeChange,
}: DatasetSelectorProps) {
  const [expanded, setExpanded] = useState(true)

  function toggleDataset(key: keyof CustomExportDatasets) {
    if (key === 'sessions') return
    onDatasetsChange({ ...datasets, [key]: !datasets[key] })
  }

  return (
    <Paper withBorder p="md" className="if-card">
      <Stack gap="md">
        <Group justify="space-between" align="center" wrap="wrap">
          <Group gap="xs">
            <Database size={18} />
            <Text fw={600}>Datasets</Text>
          </Group>
          <Switch
            size="xs"
            checked={expanded}
            onChange={() => setExpanded(!expanded)}
            label={expanded ? 'Collapse' : 'Expand'}
          />
        </Group>
        <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="xs">
          {DATASET_OPTIONS.map((option) => {
            const checked = option.key === 'sessions' || datasets[option.key]
            const disabled = option.key === 'sessions'
            return (
              <Paper
                key={option.key}
                withBorder
                p="xs"
                radius="sm"
                style={{
                  background: checked ? 'var(--mantine-color-blue-dark)' : undefined,
                  borderColor: checked ? 'var(--mantine-color-blue-5)' : undefined,
                  cursor: disabled ? 'not-allowed' : 'pointer',
                }}
                onClick={disabled ? undefined : () => toggleDataset(option.key)}
              >
                <Group justify="space-between" wrap="nowrap">
                  <Group gap="xs">
                    <option.icon size={14} />
                    <Text fw={500} fz="sm" lineClamp={1}>
                      {option.label}
                    </Text>
                    {disabled && <Text fz="xs" c="dimmed">required</Text>}
                  </Group>
                  {disabled ? (
                    <Checkbox checked size="xs" disabled />
                  ) : (
                    <Switch checked={checked} onChange={() => toggleDataset(option.key)} />
                  )}
                </Group>
                <Text fz="xs" c="dimmed" lineClamp={2}>
                  {option.description}
                </Text>
              </Paper>
            )
          })}
        </SimpleGrid>
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          <NumberInput
            size="xs"
            label="From week"
            min={1}
            value={blockStart ?? ''}
            onChange={(val) => onBlockRangeChange(typeof val === 'number' ? val : null, blockEnd)}
            placeholder="1"
          />
          <NumberInput
            size="xs"
            label="To week"
            min={1}
            value={blockEnd ?? ''}
            onChange={(val) => onBlockRangeChange(blockStart, typeof val === 'number' ? val : null)}
            placeholder="19"
          />
        </SimpleGrid>
      </Stack>
    </Paper>
  )
}
