import React, { useMemo } from 'react'
import { Alert, Badge, Box, Button, Checkbox, Group, Paper, Select, SimpleGrid, Stack, Switch, Table, Tabs, Text, TextInput, Textarea } from '@mantine/core'
import { ArrowLeft, ArrowRight, Minus, Plus, Table as TableIcon } from 'lucide-react'
import type {
  CustomExportDatasets,
  CustomExportFieldOption,
  CustomExportMapping,
  CustomExportLayout,
  CustomExportPreview,
} from '@powerlifting/types'
import { DATASET_LABELS } from './labels'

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
  suggestedCount: number
  replaceExisting: boolean
  onReplaceExistingChange: (value: boolean) => void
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
  suggestedCount,
  replaceExisting,
  onReplaceExistingChange,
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
        <Group justify="space-between" wrap="wrap" gap="sm">
          <Group gap="xs" wrap="nowrap">
            <TableIcon size={18} />
            <Text fw={600}>Layout & mappings</Text>
          </Group>
          <Button size="xs" variant="light" leftSection={<TableIcon size={14} />} loading={previewLoading} onClick={onPreview}>
            Run preview
          </Button>
        </Group>

        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm">
          <Select
            label="Layout mode"
            data={LAYOUT_OPTIONS}
            value={layout.mode}
            onChange={(val) => val && onLayoutChange({ ...layout, mode: val as CustomExportLayout['mode'] })}
          />
          {layout.mode === 'one_sheet_per_week' && (
            <TextInput
              label="Week sheet pattern"
              value={layout.week_sheet_pattern ?? ''}
              placeholder="Week {week}"
              onChange={(e) => onLayoutChange({ ...layout, week_sheet_pattern: e.currentTarget.value || undefined })}
            />
          )}
          {layout.mode === 'one_sheet_per_week' && (
            <TextInput
              label="Template week sheet"
              value={layout.template_week_sheet ?? ''}
              placeholder="Week 1"
              onChange={(e) => onLayoutChange({ ...layout, template_week_sheet: e.currentTarget.value || undefined })}
            />
          )}
          {layout.mode === 'one_sheet_per_week' && (
            <Textarea
              label="Week sheet overrides"
              value={Object.entries(layout.week_sheets ?? {}).map(([week, sheet]) => `${week}=${sheet}`).join('\n')}
              placeholder={'1=Week 1\n2=Week 2'}
              onChange={(e) => {
                const week_sheets = Object.fromEntries(e.currentTarget.value.split('\n').map((line) => line.split('=')).filter(([week, sheet]) => week?.trim() && sheet?.trim()).map(([week, sheet]) => [week.trim(), sheet.trim()]))
                onLayoutChange({ ...layout, week_sheets })
              }}
            />
          )}
        </SimpleGrid>

        <Text fw={600}>Suggested mappings</Text>

        {mappings.length === 0 && (
          <Text fz="sm" c="dimmed">
            Validate a workbook to get suggested mappings, or add a mapping below.
          </Text>
        )}

        {mappings.map((mapping, index) => (
          <Paper key={index} withBorder p="md" radius="md">
            <Stack gap="md">
              <Group justify="space-between" wrap="wrap" gap="xs">
                <Text fw={500} fz="sm">
                  {index < suggestedCount ? `Suggested mapping ${index + 1}` : `Additional mapping ${index - suggestedCount + 1}`}
                </Text>
                <Group gap={6} wrap="nowrap">
                  {index > 0 && (
                    <Button size="compact-xs" variant="subtle" leftSection={<ArrowLeft size={12} />} onClick={() => handleMoveMapping(index, -1)}>
                      Move up
                    </Button>
                  )}
                  {index < mappings.length - 1 && (
                    <Button size="compact-xs" variant="subtle" leftSection={<ArrowRight size={12} />} onClick={() => handleMoveMapping(index, 1)}>
                      Move down
                    </Button>
                  )}
                  <Button size="compact-xs" variant="light" color="red" leftSection={<Minus size={12} />} onClick={() => handleRemoveMapping(index)}>
                    Remove
                  </Button>
                </Group>
              </Group>

              <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm">
                <Select
                  label="Dataset"
                  data={enabledDatasets.map((key) => ({ value: key, label: DATASET_LABELS[key] }))}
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
                  label="Sheet target"
                  value={mapping.sheet_target}
                  placeholder="Week {week}"
                  onChange={(e) => handleUpdateMapping(index, { sheet_target: e.currentTarget.value })}
                />
                <TextInput
                  label="Week"
                  value={mapping.week ?? ''}
                  placeholder="1"
                  onChange={(e) => handleUpdateMapping(index, { week: e.currentTarget.value || undefined })}
                />
                <Select
                  label="Granularity"
                  data={GRANULARITY_OPTIONS}
                  value={mapping.granularity}
                  onChange={(val) => val && handleUpdateMapping(index, { granularity: val as CustomExportMapping['granularity'] })}
                />
                <Select
                  label="Group by"
                  data={GROUP_BY_OPTIONS}
                  value={mapping.group_by}
                  onChange={(val) => val && handleUpdateMapping(index, { group_by: val as CustomExportMapping['group_by'] })}
                />
                <Select
                  label="Overflow policy"
                  data={OVERFLOW_OPTIONS}
                  value={mapping.overflow_policy}
                  onChange={(val) => val && handleUpdateMapping(index, { overflow_policy: val as CustomExportMapping['overflow_policy'] })}
                />
              </SimpleGrid>

              <Group justify="space-between" wrap="wrap" gap="sm">
                <Text fw={500} fz="sm">
                  Columns
                </Text>
                <Button size="compact-xs" variant="subtle" leftSection={<Plus size={12} />} onClick={() => handleAddColumn(index)}>
                  Add column
                </Button>
              </Group>

              {mapping.columns.length === 0 && (
                <Text fz="xs" c="dimmed">
                  No columns yet for this mapping.
                </Text>
              )}

              <Stack gap="xs">
                {mapping.columns.map((column, colIndex) => (
                  <Paper key={`${column.col}-${colIndex}`} withBorder p="sm" radius="sm">
                    <Stack gap="sm">
                      <Text fz="xs" c="dimmed">
                        Column {colIndex + 1}
                      </Text>
                      <SimpleGrid cols={{ base: 1, sm: 4 }} spacing="xs">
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
                        <Select
                          size="xs"
                          label="Weight unit"
                          clearable
                          data={[{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }]}
                          value={column.unit ?? null}
                          onChange={(val) => handleUpdateColumn(index, colIndex, { unit: val as 'kg' | 'lb' | undefined })}
                        />
                      </SimpleGrid>
                      <Group justify="space-between" wrap="wrap" gap="xs">
                        <Switch
                          size="xs"
                          label="First row only"
                          checked={column.first_row_only}
                          onChange={(e) => handleUpdateColumn(index, colIndex, { first_row_only: e.currentTarget.checked })}
                        />
                        <Button
                          size="compact-xs"
                          variant="light"
                          color="red"
                          leftSection={<Minus size={12} />}
                          onClick={() => handleRemoveColumn(index, colIndex)}
                        >
                          Remove
                        </Button>
                      </Group>
                    </Stack>
                  </Paper>
                ))}
              </Stack>
            </Stack>
          </Paper>
        ))}

        <Group justify="space-between" wrap="wrap" gap="sm">
          <Stack gap={0}>
            <Text fw={600}>Add mapping</Text>
            <Text fz="xs" c="dimmed">Add fields AI did not include or adjust the suggested layout.</Text>
          </Stack>
          <Button size="compact-xs" variant="light" leftSection={<Plus size={12} />} onClick={handleAddMapping}>
            Add mapping
          </Button>
        </Group>

        <Stack gap="sm">
          <Text fw={600}>Live preview</Text>
          <Checkbox
            checked={replaceExisting}
            onChange={(event) => onReplaceExistingChange(event.currentTarget.checked)}
            label="Replace existing entries when syncing"
            description="Off by default. Turn this on only when you intend to overwrite data already in the destination."
          />
          {preview ? (
            <Stack gap="sm">
              {(preview.would_overwrite ?? 0) > 0 && (
                <Alert color={replaceExisting ? 'orange' : 'yellow'} title={replaceExisting ? 'Existing entries will be replaced' : 'Existing entries are protected'}>
                  {preview.would_overwrite} existing cell{preview.would_overwrite === 1 ? '' : 's'} would be overwritten.
                </Alert>
              )}
              {preview.conflicts?.map((conflict, index) => <Alert key={`${index}-${conflict}`} color="yellow">{conflict}</Alert>)}
              {preview.sheets.length > 0 ? (
                <Tabs defaultValue={preview.sheets[0].name}>
                  <Box style={{ overflowX: 'auto' }}>
                    <Tabs.List style={{ flexWrap: 'nowrap', width: 'max-content' }}>
                      {preview.sheets.map((sheet) => (
                        <Tabs.Tab key={sheet.name} value={sheet.name}>
                          {sheet.name}
                        </Tabs.Tab>
                      ))}
                    </Tabs.List>
                  </Box>
                  {preview.sheets.map((sheet) => (
                    <Tabs.Panel key={sheet.name} value={sheet.name} pt="sm">
                      <Box
                        style={{
                          overflow: 'auto',
                          maxHeight: 360,
                          border: '0.5px solid var(--border-subtle)',
                          borderRadius: 'var(--mantine-radius-md)',
                        }}
                      >
                        <Table fz="sm" verticalSpacing="xs" horizontalSpacing="sm">
                          <Table.Thead>
                            <Table.Tr>
                              {(sheet.headers[0] ?? []).map((header, idx) => (
                                <Table.Th key={idx} style={{ whiteSpace: 'nowrap' }}>
                                  {header}
                                </Table.Th>
                              ))}
                            </Table.Tr>
                          </Table.Thead>
                          <Table.Tbody>
                            {sheet.rows.map((row, rowIdx) => (
                              <Table.Tr key={rowIdx}>
                                {row.map((cell, cellIdx) => (
                                  <Table.Td key={cellIdx} style={{ whiteSpace: 'nowrap' }}>
                                    {cell}
                                  </Table.Td>
                                ))}
                              </Table.Tr>
                            ))}
                          </Table.Tbody>
                        </Table>
                      </Box>
                    </Tabs.Panel>
                  ))}
                </Tabs>
              ) : (
                <Text fz="sm" c="dimmed">
                  Preview returned no sheets.
                </Text>
              )}
              {preview.truncated && (
                <Badge size="sm" variant="light" color="orange" style={{ alignSelf: 'flex-start' }}>
                  Output truncated in preview
                </Badge>
              )}
              {preview.warnings.map((warning, idx) => (
                <Text key={idx} fz="xs" c="dimmed">
                  {warning}
                </Text>
              ))}
            </Stack>
          ) : (
            <Text fz="sm" c="dimmed">
              Run preview to see sample output.
            </Text>
          )}
        </Stack>
      </Stack>
    </Paper>
  )
}
