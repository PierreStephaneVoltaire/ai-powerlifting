import { Group, Paper, SimpleGrid, Stack, Text } from '@mantine/core'
import { Dumbbell } from 'lucide-react'
import type { WeeklyAnalysis } from '@/api/analytics'
import type { Unit } from '@/store/settingsStore'
import { formatDisplayWeight } from '@/utils/units'

export function E1rmSummary({ e1rm, unit }: { e1rm: WeeklyAnalysis['e1rm']; unit: Unit }) {
  const lifts = [['squat', 'Squat'], ['bench', 'Bench'], ['deadlift', 'Deadlift']] as const
  const metrics = [
    ['best_in_window', 'Best set in selected window'],
    ['baseline_p90', '42-day baseline (P90)'],
  ] as const
  return (
    <Paper withBorder p="md" className="if-card">
      <Group gap="xs" mb="xs"><Dumbbell size={18} /><Text fw={500}>Estimated 1 Rep Maxes</Text></Group>
      <Stack gap="sm">
        {metrics.map(([key, label]) => (
          <Stack key={key} gap={4}>
            <Text fz="xs" c="dimmed">{label}</Text>
            <SimpleGrid cols={3}>
              {lifts.map(([lift, name]) => (
                <Stack key={lift} gap={2} ta="center">
                  <Text fz="xs" c="dimmed">{name}</Text>
                  <Text fw={700}>{e1rm?.[key][lift] != null ? formatDisplayWeight(e1rm[key][lift], unit) : '—'}</Text>
                </Stack>
              ))}
            </SimpleGrid>
          </Stack>
        ))}
      </Stack>
    </Paper>
  )
}
