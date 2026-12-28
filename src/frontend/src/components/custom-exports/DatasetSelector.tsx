import type { ComponentType } from 'react'
import { Group, NumberInput, Paper, SimpleGrid, Stack, Switch, Text } from '@mantine/core'
import { Database, Droplets, File, Pill, Scale } from 'lucide-react'
import type { CustomExportDatasets } from '@powerlifting/types'
import { DATASET_LABELS } from './labels'

interface DatasetSelectorProps {
  datasets: CustomExportDatasets
  onDatasetsChange: (next: CustomExportDatasets) => void
  blockStart: number | null
  blockEnd: number | null
  onBlockRangeChange: (start: number | null, end: number | null) => void
}

const DATASET_OPTIONS: Array<{
  key: keyof CustomExportDatasets
  icon: ComponentType<{ size?: number | string; style?: Record<string, unknown> }>
  description: string
}> = [
  {
    key: 'sessions',
    icon: Database,
    description: 'Training sessions, exercises and sets',
  },
  {
    key: 'biometrics',
    icon: Scale,
    description: 'Sleep, soreness, mood, stress, energy',
  },
  {
    key: 'supplements',
    icon: Pill,
    description: 'Supplement phases and doses',
  },
  {
    key: 'block_notes',
    icon: File,
    description: 'Training block notes and decisions',
  },
  {
    key: 'diet_notes',
    icon: File,
    description: 'Nutrition and diet notes',
  },
  {
    key: 'weight_log',
    icon: Droplets,
    description: 'Session bodyweight and weigh-in entries',
  },
]

const LEGACY_LOGS_OPTION = {
  key: 'logs' as const,
  icon: File,
  description: 'Notes from older exports',
}

export function DatasetSelector({
  datasets,
  onDatasetsChange,
  blockStart,
  blockEnd,
  onBlockRangeChange,
}: DatasetSelectorProps) {
  const options = datasets.logs ? [...DATASET_OPTIONS, LEGACY_LOGS_OPTION] : DATASET_OPTIONS
  function toggleDataset(key: keyof CustomExportDatasets) {
    if (key === 'sessions') return
    onDatasetsChange({ ...datasets, [key]: !datasets[key] })
  }

  return (
    <Paper withBorder p="md" className="if-card">
      <Stack gap="md">
        <Group gap="xs" wrap="nowrap">
          <Database size={18} />
          <Text fw={600}>Datasets</Text>
        </Group>
        <Stack gap={0}>
          {options.map((option, index) => {
            const locked = option.key === 'sessions'
            return (
              <Group
                key={option.key}
                justify="space-between"
                align="center"
                wrap="nowrap"
                gap="sm"
                py="sm"
                style={{ borderTop: index > 0 ? '0.5px solid var(--border-subtle)' : undefined }}
              >
                <Group gap="sm" wrap="nowrap" align="flex-start" miw={0}>
                  <option.icon size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                  <Stack gap={0} miw={0}>
                    <Text fw={500} fz="sm" style={{ overflowWrap: 'anywhere' }}>
                      {DATASET_LABELS[option.key]}
                    </Text>
                    <Text fz="xs" c="dimmed">
                      {option.description}
                    </Text>
                  </Stack>
                </Group>
                {locked ? (
                  <Group gap="xs" wrap="nowrap" style={{ flexShrink: 0 }}>
                    <Text fz="xs" c="dimmed">
                      Locked on
                    </Text>
                    <Switch size="sm" checked disabled aria-label="Sessions locked on" />
                  </Group>
                ) : (
                  <Switch
                    size="sm"
                    style={{ flexShrink: 0 }}
                    checked={datasets[option.key]}
                    onChange={() => toggleDataset(option.key)}
                    aria-label={DATASET_LABELS[option.key]}
                  />
                )}
              </Group>
            )
          })}
        </Stack>
        <SimpleGrid cols={{ base: 2, sm: 2 }} spacing="sm">
          <NumberInput
            label="From week"
            min={1}
            value={blockStart ?? ''}
            onChange={(val) => onBlockRangeChange(typeof val === 'number' ? val : null, blockEnd)}
            placeholder="1"
          />
          <NumberInput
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

