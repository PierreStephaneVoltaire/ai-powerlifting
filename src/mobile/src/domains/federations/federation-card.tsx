import type { FederationUpdatePayload } from './api'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type {
  FederationDisplayOptions,
  FederationStandard,
  FederationStandardEntry,
  FederationStandardUnit,
  MasterFederation,
} from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { ActionButton, ChoiceChips, TextField, ToggleChip } from '@/domains/competitions'
import { FEDERATION_STATUSES, STANDARD_UNITS } from './model'
import { StandardEntryCard } from './standard-entry-card'

export interface FederationCardProps {
  federation: MasterFederation
  id: string
  draft: FederationUpdatePayload | null
  standards: Record<string, FederationStandard>
  years: string[]
  displayOptions: FederationDisplayOptions
  hasStandards: boolean
  standardUnit: FederationStandardUnit | null
  readOnly?: boolean
  saving?: boolean
  saveFailed?: boolean
  onPatch: (patch: Record<string, unknown>) => void
  onAddYear: () => void
  onRemoveYear: (year: string) => void
  onUpdateYearField: (year: string, key: 'start_date' | 'end_date', value: string) => void
  onAddStandard: (year: string) => void
  onAddIpfSet: (year: string) => void
  onUpdateEntry: (year: string, entryId: string, patch: Partial<FederationStandardEntry>) => void
  onRemoveEntry: (year: string, entryId: string) => void
  onSave: () => void
}


export function FederationCard({
  federation,
  id,
  draft,
  standards,
  years,
  displayOptions,
  hasStandards,
  standardUnit,
  readOnly = false,
  saving = false,
  saveFailed = false,
  onPatch,
  onAddYear,
  onRemoveYear,
  onUpdateYearField,
  onAddStandard,
  onAddIpfSet,
  onUpdateEntry,
  onRemoveEntry,
  onSave,
}: FederationCardProps) {
  const colors = useThemeColors()
  const [expanded, setExpanded] = useState(false)
  const status = (draft?.status as 'active' | 'archived' | undefined) ?? federation.status ?? 'active'
  const name = (draft?.name as string | undefined) ?? federation.name
  const abbreviation = (draft?.abbreviation as string | undefined) ?? federation.abbreviation
  const region = (draft?.region as string | undefined) ?? federation.region
  const websiteUrl = (draft?.website_url as string | undefined) ?? federation.website_url
  const pendingHasStandards = (draft?.has_standards as boolean | undefined)
  const statusOptions = FEDERATION_STATUSES.map((value) => ({ value, label: value === 'active' ? t('federations.status.active') : t('federations.status.archived') }))
  const unitOptions = STANDARD_UNITS.map((value) => ({ value, label: value }))

  return (
    <View
      testID={`federation-card-${id}`}
      style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((current) => !current)}
        testID={`federation-toggle-${id}`}
        style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
      >
        <View style={styles.headerRow}>
          <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={2}>
            {name}
          </Text>
          {abbreviation ? (
            <View style={[styles.badge, { backgroundColor: colors.accentBlueDim }]}>
              <Text style={[styles.badgeText, { color: colors.accent }]}>{abbreviation}</Text>
            </View>
          ) : null}
          {draft ? (
            <View style={[styles.badge, { backgroundColor: colors.statusSkippedDim }]}>
              <Text style={[styles.badgeText, { color: colors.statusSkipped }]}>
                {t('common.unsavedChanges')}
              </Text>
            </View>
          ) : null}
        </View>
        <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
          {`${status === 'active' ? t('federations.status.active') : t('federations.status.archived')}${region ? ` · ${region}` : ''}`}
        </Text>
      </Pressable>

      {expanded ? (
        <View style={styles.body}>
          <TextField
            label={t('federations.name')}
            value={name ?? ''}
            onValueChange={(value) => onPatch({ name: value })}
            disabled={readOnly}
            testID={`federation-name-${id}`}
          />
          <View style={styles.row}>
            <TextField
              label={t('federations.abbreviation')}
              value={abbreviation ?? ''}
              onValueChange={(value) => onPatch({ abbreviation: value || null })}
              disabled={readOnly}
              testID={`federation-abbreviation-${id}`}
            />
            <TextField
              label={t('federations.region')}
              value={region ?? ''}
              onValueChange={(value) => onPatch({ region: value || null })}
              disabled={readOnly}
              testID={`federation-region-${id}`}
            />
          </View>
          <TextField
            label={t('federations.website')}
            value={websiteUrl ?? ''}
            onValueChange={(value) => onPatch({ website_url: value || null })}
            disabled={readOnly}
            autoCapitalize="none"
            testID={`federation-website-${id}`}
          />
          <View style={styles.row}>
            <ChoiceChips
              options={statusOptions}
              value={status}
              onSelect={(value) => onPatch({ status: value })}
              disabled={readOnly}
              testID={`federation-status-${id}`}
            />
            <ToggleChip
              label={t('federations.hasStandards')}
              checked={pendingHasStandards ?? hasStandards ?? false}
              onToggle={(checked) => onPatch({ has_standards: checked })}
              disabled={readOnly}
              testID={`federation-has-standards-${id}`}
            />
          </View>
          <ChoiceChips
            options={unitOptions}
            value={standardUnit ?? ''}
            onSelect={(value) => onPatch({ standard_unit: value || null })}
            disabled={readOnly}
            testID={`federation-unit-${id}`}
          />
          <View style={styles.row}>
            <ToggleChip
              label={t('federations.display.showSex')}
              checked={Boolean(displayOptions.show_sex)}
              onToggle={(checked) => onPatch({ display_options: { ...displayOptions, show_sex: checked } })}
              disabled={readOnly}
              testID={`federation-display-sex-${id}`}
            />
            <ToggleChip
              label={t('federations.display.showAgeClass')}
              checked={Boolean(displayOptions.show_age_class)}
              onToggle={(checked) => onPatch({ display_options: { ...displayOptions, show_age_class: checked } })}
              disabled={readOnly}
              testID={`federation-display-age-${id}`}
            />
          </View>
          <View style={styles.row}>
            <ToggleChip
              label={t('federations.display.showWeightClass')}
              checked={Boolean(displayOptions.show_weight_class)}
              onToggle={(checked) => onPatch({ display_options: { ...displayOptions, show_weight_class: checked } })}
              disabled={readOnly}
              testID={`federation-display-weight-${id}`}
            />
            <ToggleChip
              label={t('federations.display.showCategory')}
              checked={Boolean(displayOptions.show_category)}
              onToggle={(checked) => onPatch({ display_options: { ...displayOptions, show_category: checked } })}
              disabled={readOnly}
              testID={`federation-display-category-${id}`}
            />
          </View>
          <View style={styles.yearsBlock}>
            <View style={styles.headerRow}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                {t('federations.seasons')}
              </Text>
              <Pressable
                accessibilityRole="button"
                testID={`federation-add-year-${id}`}
                disabled={readOnly}
                onPress={onAddYear}
                style={({ pressed }) => [
                  styles.smallButton,
                  { borderColor: colors.accent, opacity: readOnly ? 0.5 : pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>
                  {t('federations.addYear')}
                </Text>
              </Pressable>
            </View>
            {years.length === 0 ? (
              <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                {t('federations.noYears')}
              </Text>
            ) : years.map((year) => {
              const standard = standards[year]
              return (
                <View key={year} style={[styles.yearCard, { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}>
                  <View style={styles.headerRow}>
                    <Text style={[styles.yearTitle, { color: colors.textPrimary }, tabularNums]}>
                      {year}
                    </Text>
                    <View style={styles.headerRow}>
                      <Pressable
                        accessibilityRole="button"
                        testID={`federation-add-standard-${year}`}
                        disabled={readOnly}
                        onPress={() => onAddStandard(year)}
                        style={({ pressed }) => [
                          styles.smallButton,
                          { borderColor: colors.accent, opacity: readOnly ? 0.5 : pressed ? 0.85 : 1 },
                        ]}
                      >
                        <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>
                          {t('federations.addStandard')}
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        testID={`federation-add-ipf-${year}`}
                        disabled={readOnly}
                        onPress={() => onAddIpfSet(year)}
                        style={({ pressed }) => [
                          styles.smallButton,
                          { borderColor: colors.accent, opacity: readOnly ? 0.5 : pressed ? 0.85 : 1 },
                        ]}
                      >
                        <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>
                          {t('federations.addIpfSet')}
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        testID={`federation-remove-year-${year}`}
                        disabled={readOnly}
                        onPress={() => onRemoveYear(year)}
                        style={({ pressed }) => [
                          styles.smallButton,
                          { borderColor: colors.destructive, opacity: readOnly ? 0.5 : pressed ? 0.85 : 1 },
                        ]}
                      >
                        <Text style={{ color: colors.destructive, fontSize: 12, fontWeight: '700' }}>
                          {t('common.remove')}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                  <View style={styles.row}>
                    <TextField
                      label={t('federations.startDate')}
                      value={standard?.start_date ?? ''}
                      onValueChange={(value) => onUpdateYearField(year, 'start_date', value)}
                      disabled={readOnly}
                      placeholder="YYYY-MM-DD"
                      testID={`federation-year-start-${year}`}
                    />
                    <TextField
                      label={t('federations.endDate')}
                      value={standard?.end_date ?? ''}
                      onValueChange={(value) => onUpdateYearField(year, 'end_date', value)}
                      disabled={readOnly}
                      placeholder="YYYY-MM-DD"
                      testID={`federation-year-end-${year}`}
                    />
                  </View>
                  {(standard?.entries ?? []).map((entry) => (
                    <StandardEntryCard
                      key={entry.id}
                      entry={entry}
                      options={displayOptions}
                      readOnly={readOnly}
                      onUpdate={(patch) => onUpdateEntry(year, entry.id, patch)}
                      onRemove={() => onRemoveEntry(year, entry.id)}
                    />
                  ))}
                </View>
              )
            })}
          </View>

          {saveFailed ? (
            <Text style={{ color: colors.destructive, fontSize: 13 }}>
              {t('federations.saveFailed')}
            </Text>
          ) : null}

          <ActionButton
            label={t('common.save')}
            onPress={onSave}
            variant="primary"
            disabled={readOnly || !draft || saving}
            loading={saving}
            testID={`federation-save-${id}`}
          />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  name: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 21,
    flexShrink: 1,
  },
  badge: {
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  meta: {
    fontSize: 12,
    lineHeight: 17,
  },
  body: {
    gap: 10,
    paddingTop: 6,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  yearsBlock: {
    gap: 8,
  },
  yearCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 8,
  },
  yearTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  smallButton: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
})
