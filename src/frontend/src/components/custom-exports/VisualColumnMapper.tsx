import React, { useMemo } from 'react'
import { Badge, Box, Button, Group, Paper, Select, SimpleGrid, Stack, Switch, Table, Tabs, Text, TextInput } from '@mantine/core'
import { ArrowLeft, ArrowRight, Minus, Plus, Table as TableIcon } from 'lucide-react'
import type {
  CustomExportDatasets,
  CustomExportFieldOption,
  CustomExportMapping,
  CustomExportLayout,
  CustomExportPreview,
} from '@powerlifting/types'

interface VisualColumnMapperProps {
  datasets: CustomExportDatasets
  fields: CustomExportFieldOption[]
  layout: CustomExportLayout
  mappings: CustomExportMapping[]
  onLayoutChange: (layout: CustomExportLayout) => void
  onMappingsChange: (mappings: CustomExportMapping[]) => void
  preview: CustomExportPreview | null
  previewLoading: boolean
  onPreview: () => void
}

const DATASET_OPTION_LABELS: Record<string, string> = {
  sessions: 'Sessions',
  biometrics: 'Biometrics / Wellness',
  supplements: 'Supplements',
  logs: 'Block & Diet Logs',
  weight_log: 'Weight Log',
}

const GRANULARITY_OPTIONS: Array<{ value: CustomExportMapping['granularity']; label: string }> = [
  { value: 'exercise', label: 'Exercise' },
  { value: 'set', label: 'Set' },
  { value: 'session', label: 'Session' },
]

const GROUP_BY_OPTIONS: Array<{ value: CustomExportMapping['group_by']; label: string }> = [
  { value: 'day_of_week', label: 'Day of week' },
  { value: 'session_date', label: 'Session date' },
  { value: 'flat', label: 'Flat' },
]

const OVERFLOW_OPTIONS: Array<{ value: CustomExportMapping['overflow_policy']; label: string }> = [
  { value: 'truncate_with_warning', label: 'Truncate with warning' },
  { value: 'append_below', label: 'Append below' },
  { value: 'error', label: 'Error' },
]

const LAYOUT_OPTIONS: Array<{ value: CustomExportLayout['mode']; label: string }> = [
  { value: 'one_sheet_per_week', label: 'One sheet per week' },
  { value: 'single_sheet', label: 'Single sheet' },
]

function letterForIndex(index: number): string {
  let result = ''
  let n = index + 1
  while (n > 0) {
    const rem = (n - 1) % 26
    result = String.fromCharCode(65 + rem) + result
    n = Math.floor((n - 1) / 26)
  }
  return result
}
export function VisualColumnMapper({
  datasets,
  fields,
  layout,
  mappings,
  onLayoutChange,
  onMappingsChange,
  preview,
  previewLoading,
  onPreview,
}: VisualColumnMapperProps) {
  const enabledDatasets = useMemo(
    () =>
      Object.entries(datasets).filter(([, enabled]) => enabled).map(([key]) => key) as Array<keyof CustomExportDatasets>,
    [datasets],
  )

  const fieldsByDataset = useMemo(() => {
    const map: Record<string, CustomExportFieldOption[]> = {}
    for (const field of fields) {
      const list = map[field.dataset] ?? []
      map[field.dataset] = [...list, field]
    }
    return map
  }, [fields])

  function defaultMapping(): CustomExportMapping {
    const dataset = enabledDatasets[0] ?? 'sessions'
    return {
      dataset,
      sheet_target: layout.mode === 'one_sheet_per_week' ? 'Week {week}' : 'Export',
      granularity: 'exercise',
      group_by: 'day_of_week',
      overflow_policy: 'truncate_with_warning',
      columns: [
        { col: 'A', header: '', field: '', first_row_only: false },
      ],
    }
  }

  function handleAddMapping() {
    onMappingsChange([...mappings, defaultMapping()])
  }

  function handleRemoveMapping(index: number) {
    onMappingsChange(mappings.filter((_, i) => i !== index))
  }

  function handleMoveMapping(index: number, delta: number) {
    const next = [...mappings]
    const target = index + delta
    if (target < 0 || target >= next.length) return
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    onMappingsChange(next)
  }

  function handleUpdateMapping(index: number, patch: Partial<CustomExportMapping>) {
    onMappingsChange(mappings.map((m, i) => (i === index ? { ...m, ...patch } : m)))
  }

  function handleAddColumn(mappingIndex: number) {
    const mapping = mappings[mappingIndex]
    if (!mapping) return
    const next = [...mapping.columns, { col: letterForIndex(mapping.columns.length), header: '', field: '', first_row_only: false }]
    handleUpdateMapping(mappingIndex, { columns: next })
  }

  function handleRemoveColumn(mappingIndex: number, columnIndex: number) {
    const mapping = mappings[mappingIndex]
    if (!mapping) return
    const next = mapping.columns.filter((_, i) => i !== columnIndex)
    handleUpdateMapping(mappingIndex, { columns: next })
  }

  function handleUpdateColumn(mappingIndex: number, columnIndex: number, patch: Partial<CustomExportMapping['columns'][0]>) {
    const mapping = mappings[mappingIndex]
    if (!mapping) return
    const next = mapping.columns.map((c, i) => (i === columnIndex ? { ...c, ...patch } : c))
    handleUpdateMapping(mappingIndex, { columns: next })
  }

  return (
    <Paper withBorder p="md" className="if-card">
      <Stack gap="md">
        <Group justify="space-between" align="center" wrap="wrap">
          <Group gap="xs">
            <TableIcon size={18} />
            <Text fw={600}>Layout & mappings</Text>
          </Group>
          <Button size="xs" variant="outline" leftSection={<TableIcon size={14} />} loading={previewLoading} onClick={onPreview}>
            Live preview
          </Button>
        </Group>

        <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }} spacing="sm">
          <Select
            size="xs"
            label="Layout mode"
            data={LAYOUT_OPTIONS}
            value={layout.mode}
            onChange={(val) => val && onLayoutChange({ ...layout, mode: val as CustomExportLayout['mode'] })}
          />
          {layout.mode === 'one_sheet_per_week' && (
            <TextInput
              size="xs"
              label="Week sheet pattern"
              value={layout.week_sheet_pattern ?? ''}
              placeholder="Week {week}"
              onChange={(e) => onLayoutChange({ ...layout, week_sheet_pattern: e.currentTarget.value || undefined })}
            />
          )}
          {layout.mode === 'one_sheet_per_week' && (
            <TextInput
              size="xs"
              label="Template week sheet"
              value={layout.template_week_sheet ?? ''}
              placeholder="Week 1"
              onChange={(e) => onLayoutChange({ ...layout, template_week_sheet: e.currentTarget.value || undefined })}
            />
          )}
        </SimpleGrid>

        <Group justify="space-between" wrap="wrap" mt="sm">
          <Text fw={500} fz="sm">Column mappings</Text>
          <Button size="xs" variant="light" leftSection={<Plus size={14} />} onClick={handleAddMapping}>
            Add mapping
          </Button>
        </Group>

        {mappings.length === 0 && (
          <Text fz="xs" c="dimmed">No mappings yet. Add a mapping to map sheet columns to dataset fields.</Text>
        )}

        {mappings.map((mapping, index) => (
          <Paper key={index} withBorder p="xs" radius="md" style={{ borderColor: 'var(--border-subtle)' }}>
            <Stack gap="sm">
              <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }} spacing="sm">
                <Select
                  size="xs"
                  label="Dataset"
                  data={enabledDatasets.map((key) => ({ value: key, label: DATASET_OPTION_LABELS[key] }))}
                  value={mapping.dataset}
                  onChange={(val) => {
                    if (!val) return
                    handleUpdateMapping(index, {
                      dataset: val as CustomExportMapping['dataset'],
                      columns: [],
                    })
                  }}
                />
                <TextInput
                  size="xs"
                  label="Sheet target"
                  value={mapping.sheet_target}
                  placeholder="Week {week}"
                  onChange={(e) => handleUpdateMapping(index, { sheet_target: e.currentTarget.value })}
                />
                <Select
                  size="xs"
                  label="Granularity"
                  data={GRANULARITY_OPTIONS}
                  value={mapping.granularity}
                  onChange={(val) => val && handleUpdateMapping(index, { granularity: val as CustomExportMapping['granularity'] })}
                />
                <Select
                  size="xs"
                  label="Group by"
                  data={GROUP_BY_OPTIONS}
                  value={mapping.group_by}
                  onChange={(val) => val && handleUpdateMapping(index, { group_by: val as CustomExportMapping['group_by'] })}
                />
                <Select
                  size="xs"
                  label="Overflow policy"
                  data={OVERFLOW_OPTIONS}
                  value={mapping.overflow_policy}
                  onChange={(val) => val && handleUpdateMapping(index, { overflow_policy: val as CustomExportMapping['overflow_policy'] })}
                />
              </SimpleGrid>

              <Group justify="space-between" wrap="nowrap">
                <Text fw={500} fz="sm">Columns</Text>
                <Button size="compact-xs" variant="subtle" leftSection={<Plus size={12} />} onClick={() => handleAddColumn(index)}>
                  Add column
                </Button>
              </Group>
              <SimpleGrid cols={{ base: 1, sm: 2, md: 6 }} spacing="xs">
                {mapping.columns.map((column, colIndex) => (
                  <React.Fragment key={String(column.col ?? colIndex)}>
                    <TextInput
                      size="xs"
                      label="Col"
                      value={column.col}
                      placeholder="A"
                      onChange={(e) => handleUpdateColumn(index, colIndex, { col: e.currentTarget.value })}
                    />
                    <TextInput
                      size="xs"
                      label="Header"
                      value={column.header}
                      placeholder="Header"
                      onChange={(e) => handleUpdateColumn(index, colIndex, { header: e.currentTarget.value })}
                    />
                    <Select
                      size="xs"
                      label="Field"
                      data={fieldsByDataset[mapping.dataset]?.map((f) => ({ value: f.field, label: `${f.label} (${f.type})` })) ?? []}
                      value={column.field}
                      onChange={(val) => val && handleUpdateColumn(index, colIndex, { field: val })}
                    />
                    <Switch
                      size="xs"
                      label="First row only"
                      checked={column.first_row_only}
                      onChange={(e) => handleUpdateColumn(index, colIndex, { first_row_only: e.currentTarget.checked })}
                    />
                    <Button
                      size="xs"
                      variant="outline"
                      color="red"
                      leftSection={<Minus size={12} />}
                      onClick={() => handleRemoveColumn(index, colIndex)}
                    >
                      Remove
                    </Button>
                  </React.Fragment>
                ))}
              </SimpleGrid>

              <Group justify="flex-end" wrap="nowrap">
                {index > 0 && (
                  <Button size="xs" variant="subtle" leftSection={<ArrowLeft size={12} />} onClick={() => handleMoveMapping(index, -1)}>
                    Move up
                  </Button>
                )}
                {index < mappings.length - 1 && (
                  <Button size="xs" variant="subtle" leftSection={<ArrowRight size={12} />} ml="xs" onClick={() => handleMoveMapping(index, 1)}>
                    Move down
                  </Button>
                )}
                <Button size="xs" variant="outline" color="red" ml="auto" leftSection={<Minus size={12} />} onClick={() => handleRemoveMapping(index)}>
                  Remove mapping
                </Button>
              </Group>
            </Stack>
          </Paper>
        ))}

        <hr />

        {preview ? (
          <Tabs value={preview.sheets.length > 0 ? preview.sheets[0].name : 'empty'}>
            <Tabs.List>
              {preview.sheets.map((sheet) => (
                <Tabs.Tab key={sheet.name} value={sheet.name}>
                  {sheet.name}
                </Tabs.Tab>
              ))}
            </Tabs.List>
            {preview.sheets.map((sheet) => (
              <Tabs.Panel key={sheet.name} value={sheet.name}>
                  <Box style={{ overflowX: 'auto' }}>
                    <Table fz="sm">
                      <Table.Thead>
                        <Table.Tr>
                          {(sheet.headers[0] ?? []).map((header, idx) => (
                            <Table.Th key={idx}>{header}</Table.Th>
                          ))}
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {sheet.rows.map((row, rowIdx) => (
                          <Table.Tr key={rowIdx}>
                            {row.map((cell, cellIdx) => (
                              <Table.Td key={cellIdx}>{cell}</Table.Td>
                            ))}
                          </Table.Tr>
                        ))}
                      </Table.Tbody>
                    </Table>
                  </Box>
                  {preview.truncated && <Badge size="xs" variant="light" color="orange" mt="xs">Output truncated in preview</Badge>}
                </Tabs.Panel>
              ))}
          </Tabs>
        ) : (
          <Text fz="xs" c="dimmed">Run preview to see sample output.</Text>
        )}
      </Stack>
    </Paper>
  )
}

