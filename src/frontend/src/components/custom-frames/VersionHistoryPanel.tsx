import { useMemo, useState } from 'react'
import { Badge, Box, Button, Group, Paper, ScrollArea, Select, Stack, Text } from '@mantine/core'
import { History } from 'lucide-react'
import type { MetricDefinitionRecord } from '@/api/customFrames'
import {
  AGG_LABELS,
  FORMULA_KIND_LABELS,
  GROUP_LABELS,
  LIFT_LABELS,
  NORM_LABELS,
  SOURCE_LABELS,
  TRANSFORM_LABELS,
  formatFieldName,
} from './labels'

interface VersionHistoryPanelProps {
  versions: MetricDefinitionRecord[]
  activeVersion: number | null
  onLoadVersion: (record: MetricDefinitionRecord) => void
}

interface DiffLine {
  kind: 'same' | 'added' | 'removed'
  text: string
}

function summarizeVersion(record: MetricDefinitionRecord): string[] {
  const lines: string[] = [
    `Name: ${record.name}`,
    `Formula Type: ${FORMULA_KIND_LABELS[record.spec.kind] ?? record.spec.kind}`,
    `Training Data: ${SOURCE_LABELS[record.spec.source] ?? record.spec.source}`,
    `Time Grouping: ${GROUP_LABELS[record.spec.group_by] ?? record.spec.group_by}`,
    `Lift Filter: ${LIFT_LABELS[record.spec.lift_filter] ?? record.spec.lift_filter}`,
    `Smoothing: ${TRANSFORM_LABELS[record.spec.transform.kind] ?? record.spec.transform.kind}`,
    `Baseline Offset: ${record.spec.base_offset}`,
  ]
  if (record.spec.transform.clamp_min != null || record.spec.transform.clamp_max != null) {
    lines.push(`Range Cap: ${record.spec.transform.clamp_min ?? 'none'} to ${record.spec.transform.clamp_max ?? 'none'}`)
  }
  const paramMap = new Map(record.parameters.map(p => [p.name, p.label]))
  for (const term of record.spec.terms) {
    const fieldLabel = formatFieldName(term.field)
    const aggLabel = AGG_LABELS[term.agg] ?? term.agg
    const normLabel = term.normalize !== 'none' ? `, ${NORM_LABELS[term.normalize] ?? term.normalize}` : ''
    const weightText = term.weight_param
      ? `slider "${paramMap.get(term.weight_param) ?? term.weight_param}"`
      : `weight ${term.weight}`
    lines.push(`Input: ${fieldLabel} (${aggLabel}, ${weightText}${normLabel})`)
  }
  for (const param of record.parameters) {
    lines.push(`Slider: ${param.label} — default ${param.default}${param.unit ? ` ${param.unit}` : ''} (${param.min} to ${param.max})`)
  }
  for (const zone of record.spec.zones) {
    const cutoff = zone.max_param
      ? `up to slider "${paramMap.get(zone.max_param) ?? zone.max_param}"`
      : zone.max != null
        ? `up to ${zone.max}`
        : 'highest'
    lines.push(`Zone: ${zone.label} (${cutoff})`)
  }
  return lines
}

function buildLineDiff(a: string[], b: string[]): DiffLine[] {
  const result: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      result.push({ kind: 'same', text: a[i] })
      i += 1
      j += 1
    } else if (j < b.length && (i >= a.length || !a.slice(i, i + 4).includes(b[j]))) {
      result.push({ kind: 'added', text: b[j] })
      j += 1
    } else {
      result.push({ kind: 'removed', text: a[i] })
      i += 1
    }
  }
  return result
}

export function VersionHistoryPanel({ versions, activeVersion, onLoadVersion }: VersionHistoryPanelProps) {
  const [compareFrom, setCompareFrom] = useState<string | null>(null)
  const [compareTo, setCompareTo] = useState<string | null>(null)

  const options = useMemo(
    () => versions.map((v) => ({
      value: String(v.version),
      label: `Version ${v.version} · ${new Date(v.created_at).toLocaleDateString()}`,
    })),
    [versions],
  )

  const leftVer = useMemo(() => {
    const picked = versions.find((v) => String(v.version) === compareFrom)
    return picked ?? (versions.length > 1 ? versions[1] : versions[0]) ?? null
  }, [versions, compareFrom])

  const rightVer = useMemo(() => {
    const picked = versions.find((v) => String(v.version) === compareTo)
    return picked ?? versions[0] ?? null
  }, [versions, compareTo])

  const diffLines = useMemo(() => {
    if (!leftVer || !rightVer) return []
    return buildLineDiff(summarizeVersion(leftVer), summarizeVersion(rightVer))
  }, [leftVer, rightVer])

  if (versions.length === 0) return null

  return (
    <Paper withBorder p="md" className="if-card">
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap">
          <Group gap="xs">
            <History size={16} />
            <Text fw={600}>Version History</Text>
            <Badge size="xs" variant="light">{versions.length} {versions.length === 1 ? 'version' : 'versions'}</Badge>
          </Group>
          <Group gap="xs" wrap="wrap">
            {versions.map((ver) => (
              <Button
                key={ver.version}
                size="compact-xs"
                variant={activeVersion === ver.version ? 'filled' : 'light'}
                onClick={() => onLoadVersion(ver)}
              >
                v{ver.version}
              </Button>
            ))}
          </Group>
        </Group>

        {versions.length >= 2 && leftVer && rightVer && (
          <Stack gap="xs">
            <Group gap="sm">
              <Select
                size="xs"
                label="Earlier version"
                data={options}
                value={String(leftVer.version)}
                onChange={setCompareFrom}
              />
              <Select
                size="xs"
                label="Compare with"
                data={options}
                value={String(rightVer.version)}
                onChange={setCompareTo}
              />
            </Group>

            <ScrollArea.Autosize mah={260}>
              <Box
                p="xs"
                style={{
                  fontSize: 12,
                  lineHeight: 1.6,
                  borderRadius: 6,
                  border: '1px solid var(--mantine-color-default-border)',
                }}
              >
                {diffLines.map((line, idx) => (
                  <Box
                    key={idx}
                    px={6}
                    style={{
                      backgroundColor:
                        line.kind === 'added'
                          ? 'rgba(34, 197, 94, 0.14)'
                          : line.kind === 'removed'
                            ? 'rgba(239, 68, 68, 0.14)'
                            : 'transparent',
                      color:
                        line.kind === 'added'
                          ? '#4ade80'
                          : line.kind === 'removed'
                            ? '#f87171'
                            : 'inherit',
                    }}
                  >
                    {line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '− ' : '  '}
                    {line.text}
                  </Box>
                ))}
              </Box>
            </ScrollArea.Autosize>
          </Stack>
        )}
      </Stack>
    </Paper>
  )
}
