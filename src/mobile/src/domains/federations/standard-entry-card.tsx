import { Pressable, StyleSheet, Text, View } from 'react-native'
import type {
  AgeCategory,
  FederationDisplayOptions,
  FederationLevel,
  FederationSex,
  FederationStandardEntry,
} from '@powerlifting/types'
import { t, type StringKey } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { ChoiceChips, NumberField, TextField } from '@/domains/competitions'
import { entrySummary, FEDERATION_LEVELS, FEDERATION_SEXES } from './model'

const AGE_CLASSES: AgeCategory[] = ['open', 'subjunior', 'junior', 'master1', 'master2', 'master3', 'master4']

const AGE_CLASS_KEY: Record<AgeCategory, StringKey> = {
  open: 'federations.age.open',
  subjunior: 'federations.age.subjunior',
  junior: 'federations.age.junior',
  master1: 'federations.age.master1',
  master2: 'federations.age.master2',
  master3: 'federations.age.master3',
  master4: 'federations.age.master4',
}

export interface StandardEntryCardProps {
  entry: FederationStandardEntry
  options: FederationDisplayOptions
  readOnly?: boolean
  onUpdate: (patch: Partial<FederationStandardEntry>) => void
  onRemove: () => void
}

export function StandardEntryCard({
  entry,
  options,
  readOnly = false,
  onUpdate,
  onRemove,
}: StandardEntryCardProps) {
  const colors = useThemeColors()
  const summary = entrySummary(entry, options)
  const anyLabel = t('federations.any')
  const levelOptions = [
    { value: '', label: anyLabel },
    ...FEDERATION_LEVELS.map((level) => ({ value: level, label: level })),
  ]
  const sexOptions = [
    { value: '', label: anyLabel },
    ...FEDERATION_SEXES.map((sex) => ({ value: sex, label: sex })),
  ]
  const ageOptions = [
    { value: '', label: anyLabel },
    ...AGE_CLASSES.map((age) => ({ value: age, label: t(AGE_CLASS_KEY[age]) })),
  ]

  return (
    <View
      testID={`standard-entry-${entry.id}`}
      style={[styles.card, { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
    >
      <View style={styles.headerRow}>
        <Text style={[styles.summary, { color: colors.textPrimary }]} numberOfLines={1}>
          {summary}
        </Text>
        <Text style={[styles.total, { color: colors.accent }, tabularNums]}>
          {entry.qualifying_total}
        </Text>
      </View>
      <ChoiceChips
        options={levelOptions}
        value={entry.level ?? ''}
        onSelect={(value) => onUpdate({ level: (value || undefined) as FederationLevel | undefined })}
        disabled={readOnly}
        testID={`entry-level-${entry.id}`}
      />
      {options.show_sex ? (
        <ChoiceChips
          options={sexOptions}
          value={entry.sex ?? ''}
          onSelect={(value) => onUpdate({ sex: (value || undefined) as FederationSex | undefined })}
          disabled={readOnly}
          testID={`entry-sex-${entry.id}`}
        />
      ) : null}
      {options.show_age_class ? (
        <ChoiceChips
          options={ageOptions}
          value={entry.age_class ?? ''}
          onSelect={(value) => onUpdate({ age_class: (value || undefined) as AgeCategory | undefined })}
          disabled={readOnly}
          testID={`entry-age-${entry.id}`}
        />
      ) : null}
      <View style={styles.row}>
        {options.show_weight_class ? (
          <TextField
            label={t('federations.weightClass')}
            value={entry.weight_class ?? ''}
            onValueChange={(value) => onUpdate({ weight_class: value || undefined })}
            disabled={readOnly}
            placeholder="any"
            testID={`entry-weight-${entry.id}`}
          />
        ) : null}
        {options.show_category ? (
          <TextField
            label={t('federations.category')}
            value={entry.category ?? ''}
            onValueChange={(value) => onUpdate({ category: value || undefined })}
            disabled={readOnly}
            placeholder="beginner, elite…"
            testID={`entry-category-${entry.id}`}
          />
        ) : null}
      </View>
      <View style={styles.row}>
        <NumberField
          label={t('federations.qualifyingTotal')}
          value={entry.qualifying_total}
          onValueChange={(value) => onUpdate({ qualifying_total: value ?? 0 })}
          disabled={readOnly}
          testID={`entry-total-${entry.id}`}
        />
        <Pressable
          accessibilityRole="button"
          testID={`entry-remove-${entry.id}`}
          disabled={readOnly}
          onPress={onRemove}
          style={({ pressed }) => [
            styles.removeButton,
            { borderColor: colors.destructive, opacity: readOnly ? 0.5 : pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={{ color: colors.destructive, fontSize: 13, fontWeight: '700' }}>
            {t('common.remove')}
          </Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  summary: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  total: {
    fontSize: 14,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  removeButton: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
})
