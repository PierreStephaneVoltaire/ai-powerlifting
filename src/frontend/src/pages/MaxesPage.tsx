import { fetchGlossary } from '@/api/client'
import { useState, useMemo, useEffect } from 'react'
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts'
import { Paper, Title, Text, Select, SimpleGrid, Stack, Group, Table } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { useProgramStore } from '@/store/programStore'
import { useSettingsStore } from '@/store/settingsStore'
import { allTimeMaxByExercise, maxByCategoryInWindow, categorizeExercise } from '@/utils/volume'
import { displayWeight } from '@/utils/units'
import type { LiftCategory } from '@/utils/volume'
import type { GlossaryExercise, Program } from '@powerlifting/types'

const BIG3_COLORS: Record<string, string> = {
  squat: '#6366f1',
  bench: '#3b82f6',
  deadlift: '#f97316',
}

const BIG3_LABELS: Record<string, string> = {
  squat: 'Squat',
  bench: 'Bench',
  deadlift: 'Deadlift',
}

function big3PieData(maxes: Record<string, number>) {
  return (['squat', 'bench', 'deadlift'] as LiftCategory[])
    .filter((cat) => maxes[cat] > 0)
    .map((cat) => ({
      name: BIG3_LABELS[cat],
      value: maxes[cat],
      category: cat,
    }))
}

function Big3Pie({ maxes }: { maxes: Record<string, number> }) {
  const isMobile = useMediaQuery('(max-width: 639px)')
  const data = big3PieData(maxes)
  if (data.length === 0) return <Text size="sm" c="dimmed">No data.</Text>
  const byName = new Map(data.map((d) => [d.name, d.value]))

  return (
    <ResponsiveContainer width="100%" height={isMobile ? 230 : 250}>
      <PieChart>
        <Pie
          data={data}
          dataKey="value"
          nameKey="name"
          cx="50%"
          cy={isMobile ? '46%' : '50%'}
          outerRadius={isMobile ? 72 : 86}
          label={isMobile ? false : ({ name, value }: { name: string; value: number }) => `${name}: ${Number(value).toFixed(1)} kg`}
        >
          {data.map((entry) => (
            <Cell key={entry.category} fill={BIG3_COLORS[entry.category]} />
          ))}
        </Pie>
        <Tooltip formatter={(value: number) => [`${Number(value).toFixed(1)} kg`]} />
        <Legend
          formatter={(value: string) => {
            const kg = byName.get(value)
            return isMobile && kg != null ? `${value} ${Number(kg).toFixed(1)} kg` : value
          }}
        />
      </PieChart>
    </ResponsiveContainer>
  )
}

export default function MaxesPage({ viewProgram, embedded = false }: { viewProgram?: Program | null; embedded?: boolean } = {}) {
  const { program: ownProgram } = useProgramStore()
  const program = viewProgram !== undefined ? viewProgram : ownProgram
  const { unit } = useSettingsStore()
  const [block, setBlock] = useState('current')
  const [glossary, setGlossary] = useState<GlossaryExercise[]>([])

  useEffect(() => {
    fetchGlossary().then(setGlossary).catch(() => {})
  }, [])

  const categoryLookup = useMemo(() => {
    const map = new Map<string, LiftCategory>()
    for (const ex of glossary) {
      map.set(ex.name.toLowerCase(), ex.category)
    }
    return map
  }, [glossary])

  const availableBlocks = useMemo(() => {
    if (!program) return ['current']
    const blocks = new Set<string>()
    for (const s of program.sessions) blocks.add(s.block ?? 'current')
    return Array.from(blocks).sort()
  }, [program])

  const allTimeMaxes = useMemo(() => {
    if (!program) return new Map<string, { kg: number; displayName: string }>()
    return allTimeMaxByExercise(program.sessions, block)
  }, [program, block])

  const allTimeBig3 = useMemo(() => {
    const result: Record<string, number> = { squat: 0, bench: 0, deadlift: 0 }
    allTimeMaxes.forEach(({ kg }, key) => {
      const cat = categorizeExercise(key, categoryLookup)
      if (cat in result && kg > result[cat]) result[cat] = kg
    })
    return result
  }, [allTimeMaxes, categoryLookup])

  const maxTableRows = useMemo(() => {
    return Array.from(allTimeMaxes.entries())
      .sort((a, b) => b[1].kg - a[1].kg)
  }, [allTimeMaxes])

  const upcomingComps = useMemo(() => {
    if (!program?.competitions) return []
    return program.competitions
      .filter((c) => c.status !== 'skipped' && new Date(c.date) >= new Date())
      .sort((a, b) => a.date.localeCompare(b.date))
  }, [program])

  const compWindows = useMemo(() => {
    if (!program || upcomingComps.length === 0) return []

    const allCompDates = [...upcomingComps.map((c) => c.date)].sort()
    const programStart = program.meta?.program_start ?? program.sessions[0]?.date ?? ''

    return upcomingComps.map((comp) => {
      const compIdx = allCompDates.indexOf(comp.date)
      const windowStart = compIdx > 0 ? allCompDates[compIdx - 1] : programStart
      const maxes = maxByCategoryInWindow(program.sessions, glossary, windowStart, comp.date, ['squat', 'bench', 'deadlift'], block)
      const targets = comp.targets
        ? { squat: comp.targets.squat_kg, bench: comp.targets.bench_kg, deadlift: comp.targets.deadlift_kg }
        : null
      return { comp, maxes, targets }
    })
  }, [program, upcomingComps, block])

  if (!program) {
    return <Text c="dimmed">Loading...</Text>
  }

  return (
    <Stack gap="md">
      <Group justify="space-between">
        <div>
          {!embedded && <Title order={2}>Maxes</Title>}
          <Text size="sm" c="dimmed">
            Heaviest weight per exercise and big 3 strength distribution
          </Text>
        </div>
        {availableBlocks.length > 1 && (
          <Select
            value={block}
            onChange={(v) => setBlock(v ?? 'current')}
            data={availableBlocks.map((b) => ({
              value: b,
              label: b === 'current' ? 'Current Block' : b,
            }))}
            w={180}
          />
        )}
      </Group>

      {/* All-Time Max Table */}
      <Paper withBorder p="md">
        <Text fw={500} mb="xs">All-Time Maxes</Text>
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Exercise</Table.Th>
              <Table.Th style={{ textAlign: 'right' }}>Max</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {maxTableRows.map(([, { kg, displayName }]) => (
              <Table.Tr key={displayName}>
                <Table.Td>{displayName}</Table.Td>
                <Table.Td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{displayWeight(kg, unit)}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Paper>

      {/* Big 3 Pie — All Time */}
      <Paper withBorder p="md">
        <Text fw={500} mb="xs">Big 3 Distribution (All Time)</Text>
        <Big3Pie maxes={allTimeBig3} />
      </Paper>

      {/* Per-Competition Goal Pies */}
      {compWindows.length > 0 && (
        <Stack gap="md">
          <Text fw={500}>Competition Goals</Text>
          <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
            {compWindows.map(({ comp, maxes, targets }) => (
              <Paper key={comp.date} withBorder p="md">
                <Stack gap="xs" mb="xs">
                  <Text fw={500}>{comp.name}</Text>
                  <Text size="sm" c="dimmed">
                    {comp.date} &middot; {comp.federation} &middot; {comp.weight_class_kg}kg
                  </Text>
                </Stack>
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                  <div>
                    <Text size="xs" c="dimmed" mb={4}>Current Max</Text>
                    <Big3Pie maxes={maxes} />
                  </div>
                  {targets && (
                    <div>
                      <Text size="xs" c="dimmed" mb={4}>Target</Text>
                      <Big3Pie maxes={targets} />
                    </div>
                  )}
                </SimpleGrid>
              </Paper>
            ))}
          </SimpleGrid>
        </Stack>
      )}
    </Stack>
  )
}
