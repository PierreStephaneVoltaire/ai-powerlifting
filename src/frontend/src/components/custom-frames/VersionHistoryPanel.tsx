import { useMemo, useState } from 'react'
import { Badge, Box, Button, Group, Paper, ScrollArea, Select, Stack, Text } from '@mantine/core'
import { History } from 'lucide-react'
import type { MetricDefinitionRecord } from '@/api/customFrames'

interface VersionHistoryPanelProps {
  versions: MetricDefinitionRecord[]
  activeVersion: number | null
  onLoadVersion: (record: MetricDefinitionRecord) => void
}

interface DiffLine {
  kind: 'same' | 'added' | 'removed'
  text: string
}

function buildLineDiff(baseText: string, targetText: string): DiffLine[] {
  const a = baseText.split('\n')
  const b = targetText.split('\n')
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
    () => versions.map((v) => ({ value: String(v.version), label: `v${v.version} · ${v.definition_hash.slice(0, 8)}` })),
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
    const leftText = JSON.stringify({ spec: leftVer.spec, parameters: leftVer.parameters }, null, 2)
    const rightText = JSON.stringify({ spec: rightVer.spec, parameters: rightVer.parameters }, null, 2)
    return buildLineDiff(leftText, rightText)
  }, [leftVer, rightVer])

  if (versions.length === 0) return null

  return (
    <Paper withBorder p="md" className="if-card">
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap">
          <Group gap="xs">
            <History size={16} />
            <Text fw={600}>Immutable Version History & Diff</Text>
            <Badge size="xs" variant="light">{versions.length} versions</Badge>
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
                label="Base version"
                data={options}
                value={String(leftVer.version)}
                onChange={setCompareFrom}
              />
              <Select
                size="xs"
                label="Compare version"
                data={options}
                value={String(rightVer.version)}
                onChange={setCompareTo}
              />
            </Group>

            <ScrollArea.Autosize mah={260}>
              <Box
                p="xs"
                style={{
                  fontFamily: 'var(--font-mono, monospace)',
                  fontSize: 11,
                  lineHeight: 1.5,
                  borderRadius: 6,
                  border: '1px solid var(--mantine-color-default-border)',
                }}
              >
                {diffLines.map((line, idx) => (
                  <Box
                    key={idx}
                    px={6}
                    style={{
                      whiteSpace: 'pre',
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
                    {line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  '}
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
