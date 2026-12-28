import { useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import type { CustomExportLayout, CustomExportMapping } from '@powerlifting/types'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { Badge, Chip, LinkButton, Muted, Row } from '@/domains/analysis/ui'
import {
  createMapping,
  MAPPING_DATASET_KEYS,
  type MappingDatasetKey,
} from './model'

const DATASET_LABEL_KEYS: Record<MappingDatasetKey, StringKey> = {
  sessions: 'customExports.dataset.sessions',
  biometrics: 'customExports.dataset.biometrics',
  supplements: 'customExports.dataset.supplements',
  logs: 'customExports.dataset.logs',
  block_notes: 'customExports.dataset.block_notes',
  diet_notes: 'customExports.dataset.diet_notes',
  weight_log: 'customExports.dataset.weight_log',
}

interface MappingsSectionProps {
  layout: CustomExportLayout
  mappings: CustomExportMapping[]
  showLegacyLogs: boolean
  onAddWeekSheet: (week: string, sheetName: string) => void
  onRemoveWeekSheet: (week: string) => void
  onAddMapping: (mapping: CustomExportMapping) => void
  onRemoveMapping: (index: number) => void
}

export function MappingsSection({
  layout,
  mappings,
  showLegacyLogs,
  onAddWeekSheet,
  onRemoveWeekSheet,
  onAddMapping,
  onRemoveMapping,
}: MappingsSectionProps) {
  const colors = useThemeColors()

  const [weekKey, setWeekKey] = useState('')
  const [weekSheetName, setWeekSheetName] = useState('')

  const [dataset, setDataset] = useState<MappingDatasetKey>('sessions')
  const [week, setWeek] = useState('')
  const [sheetTarget, setSheetTarget] = useState('')
  const [col, setCol] = useState('')
  const [header, setHeader] = useState('')
  const [field, setField] = useState('')
  const [unit, setUnit] = useState<'kg' | 'lb' | ''>('')
  const [formError, setFormError] = useState<string | null>(null)

  const datasetOptions: MappingDatasetKey[] = showLegacyLogs
    ? [...MAPPING_DATASET_KEYS, 'logs']
    : MAPPING_DATASET_KEYS

  const weekSheetEntries = Object.entries(layout.week_sheets ?? {})

  const handleAddWeekSheet = () => {
    if (!weekKey.trim() || !weekSheetName.trim()) return
    onAddWeekSheet(weekKey, weekSheetName)
    setWeekKey('')
    setWeekSheetName('')
  }

  const handleAddMapping = () => {
    const next = createMapping({
      dataset,
      week,
      sheetTarget,
      col,
      header,
      field,
      unit: unit || undefined,
    })
    if (!next) {
      setFormError(t('customExports.mappings.invalidMapping'))
      return
    }
    setFormError(null)
    onAddMapping(next)
    setCol('')
    setHeader('')
    setField('')
  }

  return (
    <View style={styles.section} testID="custom-exports-mappings-section">
      {layout.mode === 'one_sheet_per_week' ? (
        <View style={styles.group}>
          <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>
            {t('customExports.mappings.weekSheetsTitle')}
          </Text>
          {weekSheetEntries.map(([entryWeek, sheetName]) => (
            <View key={entryWeek} style={styles.itemRow}>
              <Text style={{ color: colors.textSecondary, fontSize: 12, flex: 1 }}>
                {entryWeek} → {sheetName}
              </Text>
              <LinkButton
                label={t('common.remove')}
                testID={`custom-exports-remove-week-sheet-${entryWeek}`}
                onPress={() => onRemoveWeekSheet(entryWeek)}
              />
            </View>
          ))}
          <View style={styles.inlineInputs}>
            <TextInput
              testID="custom-exports-input-week-sheet-key"
              value={weekKey}
              onChangeText={setWeekKey}
              placeholder={t('customExports.mappings.weekPlaceholder')}
              placeholderTextColor={colors.textMuted}
              style={[styles.input, styles.smallInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
            />
            <TextInput
              testID="custom-exports-input-week-sheet-name"
              value={weekSheetName}
              onChangeText={setWeekSheetName}
              placeholder={t('customExports.mappings.sheetPlaceholder')}
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
            />
          </View>
          <Row>
            <LinkButton
              label={t('customExports.mappings.addWeekSheet')}
              testID="custom-exports-add-week-sheet"
              disabled={!weekKey.trim() || !weekSheetName.trim()}
              onPress={handleAddWeekSheet}
            />
          </Row>
        </View>
      ) : null}

      <View style={styles.group}>
        <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>
          {t('customExports.mappings.suggestedTitle')}
        </Text>
        {mappings.length === 0 ? (
          <Muted>{t('customExports.mappings.empty')}</Muted>
        ) : (
          mappings.map((mapping, index) => (
            <View key={`${mapping.dataset}-${mapping.sheet_target}-${index}`} style={styles.mappingCard}>
              <View style={styles.itemRow}>
                <Row>
                  <Badge label={t(DATASET_LABEL_KEYS[mapping.dataset] ?? 'customExports.dataset.sessions')} tone="accent" />
                  {mapping.week ? <Badge label={`W${mapping.week}`} /> : null}
                  <Text style={{ color: colors.textPrimary, fontSize: 12, fontWeight: '600' }}>
                    {mapping.sheet_target}
                  </Text>
                </Row>
                <LinkButton
                  label={t('common.remove')}
                  testID={`custom-exports-remove-mapping-${index}`}
                  onPress={() => onRemoveMapping(index)}
                />
              </View>
              <Row>
                {mapping.columns.map((column, colIndex) => (
                  <Badge
                    key={`${column.col}-${column.field}-${colIndex}`}
                    label={`${column.col}: ${column.field}${column.unit ? ` (${column.unit})` : ''}`}
                  />
                ))}
              </Row>
            </View>
          ))
        )}
      </View>

      <View style={styles.group} testID="custom-exports-add-mapping-section">
        <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>
          {t('customExports.mappings.addTitle')}
        </Text>
        <Row>
          {datasetOptions.map((key) => (
            <Chip
              key={key}
              label={t(DATASET_LABEL_KEYS[key])}
              active={dataset === key}
              testID={`custom-exports-mapping-dataset-${key}`}
              onPress={() => setDataset(key)}
            />
          ))}
        </Row>
        <View style={styles.inlineInputs}>
          <TextInput
            testID="custom-exports-input-mapping-week"
            value={week}
            onChangeText={setWeek}
            placeholder={t('customExports.mappings.weekPlaceholder')}
            placeholderTextColor={colors.textMuted}
            style={[styles.input, styles.smallInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
          />
          <TextInput
            testID="custom-exports-input-mapping-sheet"
            value={sheetTarget}
            onChangeText={setSheetTarget}
            placeholder={t('customExports.mappings.sheetPlaceholder')}
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
          />
        </View>
        <View style={styles.inlineInputs}>
          <TextInput
            testID="custom-exports-input-mapping-col"
            value={col}
            onChangeText={setCol}
            placeholder={t('customExports.mappings.colPlaceholder')}
            placeholderTextColor={colors.textMuted}
            autoCapitalize="characters"
            style={[styles.input, styles.smallInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
          />
          <TextInput
            testID="custom-exports-input-mapping-header"
            value={header}
            onChangeText={setHeader}
            placeholder={t('customExports.mappings.headerPlaceholder')}
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
          />
        </View>
        <TextInput
          testID="custom-exports-input-mapping-field"
          value={field}
          onChangeText={setField}
          placeholder={t('customExports.mappings.fieldPlaceholder')}
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
        />
        <Row>
          <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
            {t('customExports.mappings.unitLabel')}
          </Text>
          <Chip
            label={t('customExports.mappings.unitDefault')}
            active={unit === ''}
            testID="custom-exports-mapping-unit-default"
            onPress={() => setUnit('')}
          />
          <Chip
            label="kg"
            active={unit === 'kg'}
            testID="custom-exports-mapping-unit-kg"
            onPress={() => setUnit('kg')}
          />
          <Chip
            label="lb"
            active={unit === 'lb'}
            testID="custom-exports-mapping-unit-lb"
            onPress={() => setUnit('lb')}
          />
        </Row>
        {formError ? (
          <Text style={{ color: colors.statusFailed, fontSize: 12 }}>{formError}</Text>
        ) : null}
        <Row>
          <LinkButton
            label={t('customExports.mappings.addButton')}
            testID="custom-exports-add-mapping-button"
            onPress={handleAddMapping}
          />
        </Row>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  section: {
    gap: 12,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.25)',
  },
  group: {
    gap: 6,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  mappingCard: {
    gap: 4,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.2)',
  },
  inlineInputs: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    flex: 1,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
  },
  smallInput: {
    flex: 0.45,
  },
})
