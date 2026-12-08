import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { useWeightUnit } from '@/domains/settings'

export interface SessionSummaryCardProps {
  disabled: boolean
  draftFor: (key: string) => string
  onDraftChange: (key: string, text: string) => void
  onNotesHelperPress?: () => void
}

export function SessionSummaryCard({ disabled, draftFor, onDraftChange, onNotesHelperPress }: SessionSummaryCardProps) {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  const bodyWeightLabel = `${t('publicProfile.bodyweightLabel')} (${unit})`

  return (
    <View
      testID="session-summary-card"
      style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
    >
      <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('sessions.summary')}</Text>
      <View style={styles.metricsRow}>
        <View style={styles.metricField}>
          <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('sessions.sessionRpe')}</Text>
          <TextInput
            value={draftFor('session:session_rpe')}
            onChangeText={text => onDraftChange('session:session_rpe', text)}
            editable={!disabled}
            keyboardType="decimal-pad"
            placeholder="--"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={t('sessions.sessionRpe')}
            testID="session-rpe"
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
          />
        </View>
        <View style={styles.metricField}>
          <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{bodyWeightLabel}</Text>
          <TextInput
            value={draftFor('session:body_weight_kg')}
            onChangeText={text => onDraftChange('session:body_weight_kg', text)}
            editable={!disabled}
            keyboardType="decimal-pad"
            placeholder="--"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={bodyWeightLabel}
            testID="session-body-weight"
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
          />
        </View>
      </View>
      <View style={styles.notesField}>
        <View style={styles.notesHeader}>
          <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('sessions.sessionNotes')}</Text>
          {onNotesHelperPress ? (
            <Pressable
              accessibilityRole="button"
              testID="session-notes-helper-open"
              disabled={disabled}
              onPress={onNotesHelperPress}
              style={({ pressed }) => [styles.notesHelperButton, { opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }]}
            >
              <Text style={[styles.notesHelperText, { color: colors.accent }]}>{t('sessions.notesHelper')}</Text>
            </Pressable>
          ) : null}
        </View>
        <TextInput
          value={draftFor('session:session_notes')}
          onChangeText={text => onDraftChange('session:session_notes', text)}
          editable={!disabled}
          multiline
          placeholder={t('sessions.notesPlaceholder')}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t('sessions.sessionNotes')}
          testID="session-notes"
          style={[styles.notesInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
        />
      </View>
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
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  metricField: {
    flex: 1,
    gap: 4,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  input: {
    minHeight: 44,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    fontSize: 15,
    textAlign: 'center',
  },
  notesField: {
    gap: 4,
  },
  notesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  notesHelperButton: {
    minHeight: 28,
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  notesHelperText: {
    fontSize: 12,
    fontWeight: '700',
  },
  notesInput: {
    minHeight: 88,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 15,
  },
})
