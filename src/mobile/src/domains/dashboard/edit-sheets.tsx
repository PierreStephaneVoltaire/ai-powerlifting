import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { BottomSheet } from '@expo/ui/community/bottom-sheet'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { useWeightUnit } from '@/domains/settings'

export interface MaxesEditSheetProps {
  open: boolean
  onDismiss: () => void
  drafts: Record<'squat' | 'bench' | 'deadlift', string>
  onChange: (lift: 'squat' | 'bench' | 'deadlift', value: string) => void
  onSave: () => void
  saving: boolean
  error: string | null
}

const LIFT_LABELS = {
  squat: 'dashboard.lift.squat',
  bench: 'dashboard.lift.bench',
  deadlift: 'dashboard.lift.deadlift',
} as const

export function MaxesEditSheet({ open, onDismiss, drafts, onChange, onSave, saving, error }: MaxesEditSheetProps) {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  return (
      <BottomSheet index={open ? 0 : -1} snapPoints={['70%']} onClose={onDismiss} backgroundStyle={{ backgroundColor: colors.bgSurface }} testID="dashboard-maxes-sheet">
        <View style={[styles.sheetColumn, { gap: 14, backgroundColor: colors.bgSurface }]}>
          <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{t('dashboard.targets')}</Text>
          {(['squat', 'bench', 'deadlift'] as const).map((lift) => (
            <View key={lift} style={{ gap: 6 }}>
              <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{`${t(LIFT_LABELS[lift])} (${unit})`}</Text>
              <TextInput
                accessibilityLabel={t(LIFT_LABELS[lift])}
                testID={`dashboard-input-target-${lift}`}
                value={drafts[lift]}
                onChangeText={(value) => onChange(lift, value)}
                keyboardType="decimal-pad"
                style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                placeholder={unit}
                placeholderTextColor={colors.textMuted}
              />
            </View>
          ))}
          {error ? <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={styles.action}>
              <Pressable accessibilityRole="button" testID="dashboard-maxes-cancel" onPress={onDismiss} style={({ pressed }) => [{ minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, opacity: pressed ? 0.7 : 1 }]}><Text style={{ color: colors.accent, fontWeight: '600', fontSize: 15 }}>{t('common.cancel')}</Text></Pressable>
            </View>
            <View style={styles.action}>
              <Pressable accessibilityRole="button" testID="dashboard-maxes-save" disabled={saving} onPress={onSave} style={({ pressed }) => [{ minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.accent, opacity: saving ? 0.5 : pressed ? 0.8 : 1 }]}><Text style={{ color: colors.onAccent, fontWeight: '600', fontSize: 15 }}>{saving ? t('common.saving') : t('common.save')}</Text></Pressable>
            </View>
          </View>
        </View>
      </BottomSheet>
  )
}

export interface WeightEditSheetProps {
  open: boolean
  onDismiss: () => void
  draft: string
  onChange: (value: string) => void
  onSave: () => void
  saving: boolean
  error: string | null
}

export function WeightEditSheet({ open, onDismiss, draft, onChange, onSave, saving, error }: WeightEditSheetProps) {
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  return (
      <BottomSheet index={open ? 0 : -1} snapPoints={['70%']} onClose={onDismiss} backgroundStyle={{ backgroundColor: colors.bgSurface }} testID="dashboard-weight-sheet">
        <View style={[styles.sheetColumn, { gap: 14, backgroundColor: colors.bgSurface }]}>
          <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{`${t('dashboard.bodyweight')} (${unit})`}</Text>
          <TextInput
            accessibilityLabel={t('dashboard.bodyweight')}
            testID="dashboard-input-body-weight"
            value={draft}
            onChangeText={onChange}
            keyboardType="decimal-pad"
            style={[styles.inputLarge, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
            placeholder={unit}
            placeholderTextColor={colors.textMuted}
          />
          {error ? <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={styles.action}>
              <Pressable accessibilityRole="button" testID="dashboard-weight-cancel" onPress={onDismiss} style={({ pressed }) => [{ minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, opacity: pressed ? 0.7 : 1 }]}><Text style={{ color: colors.accent, fontWeight: '600', fontSize: 15 }}>{t('common.cancel')}</Text></Pressable>
            </View>
            <View style={styles.action}>
              <Pressable accessibilityRole="button" testID="dashboard-weight-save" disabled={saving} onPress={onSave} style={({ pressed }) => [{ minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.accent, opacity: saving ? 0.5 : pressed ? 0.8 : 1 }]}><Text style={{ color: colors.onAccent, fontWeight: '600', fontSize: 15 }}>{saving ? t('common.saving') : t('common.save')}</Text></Pressable>
            </View>
          </View>
        </View>
      </BottomSheet>
  )
}

export interface MeasurementsEditSheetProps {
  open: boolean
  onDismiss: () => void
  heightDraft: string
  wingspanDraft: string
  legLengthDraft: string
  legLandmark: string | null
  bodyFat: string | null
  onChangeHeight: (value: string) => void
  onChangeWingspan: (value: string) => void
  onChangeLegLength: (value: string) => void
  onChangeLegLandmark: (value: string | null) => void
  onChangeBodyFat: (value: string | null) => void
  onSave: () => void
  saving: boolean
  error: string | null
}

const LANDMARK_OPTIONS = ['inseam', 'trochanterion'] as const
const BODY_FAT_OPTIONS = ['under_10', '10_15', '15_20', '20_25', '25_30', 'over_30'] as const

const LANDMARK_LABEL_KEYS = {
  inseam: 'dashboard.legLandmark.inseam',
  trochanterion: 'dashboard.legLandmark.trochanterion',
} as const

const BODY_FAT_LABEL_KEYS = {
  under_10: 'dashboard.bodyFat.under_10',
  '10_15': 'dashboard.bodyFat.10_15',
  '15_20': 'dashboard.bodyFat.15_20',
  '20_25': 'dashboard.bodyFat.20_25',
  '25_30': 'dashboard.bodyFat.25_30',
  over_30: 'dashboard.bodyFat.over_30',
} as const

export function MeasurementsEditSheet({
  open,
  onDismiss,
  heightDraft,
  wingspanDraft,
  legLengthDraft,
  legLandmark,
  bodyFat,
  onChangeHeight,
  onChangeWingspan,
  onChangeLegLength,
  onChangeLegLandmark,
  onChangeBodyFat,
  onSave,
  saving,
  error,
}: MeasurementsEditSheetProps) {
  const colors = useThemeColors()
  return (
      <BottomSheet index={open ? 0 : -1} snapPoints={['70%']} onClose={onDismiss} backgroundStyle={{ backgroundColor: colors.bgSurface }} testID="dashboard-measurements-sheet">
        <View style={[styles.sheetColumn, { gap: 14, backgroundColor: colors.bgSurface }]}>
          <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{t('dashboard.anthropometrics')}</Text>
          <View style={{ gap: 6 }}>
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('dashboard.height')}</Text>
            <TextInput
              accessibilityLabel={t('dashboard.height')}
              testID="dashboard-input-height"
              value={heightDraft}
              onChangeText={onChangeHeight}
              keyboardType="decimal-pad"
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
              placeholder="cm"
              placeholderTextColor={colors.textMuted}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('dashboard.wingspan')}</Text>
            <TextInput
              accessibilityLabel={t('dashboard.wingspan')}
              testID="dashboard-input-wingspan"
              value={wingspanDraft}
              onChangeText={onChangeWingspan}
              keyboardType="decimal-pad"
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
              placeholder="cm"
              placeholderTextColor={colors.textMuted}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('dashboard.legLength')}</Text>
            <TextInput
              accessibilityLabel={t('dashboard.legLength')}
              testID="dashboard-input-leg-length"
              value={legLengthDraft}
              onChangeText={onChangeLegLength}
              keyboardType="decimal-pad"
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
              placeholder="cm"
              placeholderTextColor={colors.textMuted}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('dashboard.legLandmarkLabel')}</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {LANDMARK_OPTIONS.map((option) => (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  accessibilityState={{ selected: legLandmark === option }}
                  testID={`dashboard-landmark-${option}`}
                  onPress={() => onChangeLegLandmark(legLandmark === option ? null : option)}
                  style={({ pressed }) => [
                    styles.chip,
                    { backgroundColor: legLandmark === option ? colors.accent : colors.bgElevated, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <Text style={{ color: legLandmark === option ? colors.onAccent : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                    {t(LANDMARK_LABEL_KEYS[option])}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('dashboard.bodyFatLabel')}</Text>
            <View style={styles.chipWrap}>
              {BODY_FAT_OPTIONS.map((option) => (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  accessibilityState={{ selected: bodyFat === option }}
                  testID={`dashboard-body-fat-${option}`}
                  onPress={() => onChangeBodyFat(bodyFat === option ? null : option)}
                  style={({ pressed }) => [
                    styles.chip,
                    { backgroundColor: bodyFat === option ? colors.accent : colors.bgElevated, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <Text style={{ color: bodyFat === option ? colors.onAccent : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                    {t(BODY_FAT_LABEL_KEYS[option])}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          {error ? <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={styles.action}>
              <Pressable accessibilityRole="button" testID="dashboard-measurements-cancel" onPress={onDismiss} style={({ pressed }) => [{ minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, opacity: pressed ? 0.7 : 1 }]}><Text style={{ color: colors.accent, fontWeight: '600', fontSize: 15 }}>{t('common.cancel')}</Text></Pressable>
            </View>
            <View style={styles.action}>
              <Pressable accessibilityRole="button" testID="dashboard-measurements-save" disabled={saving} onPress={onSave} style={({ pressed }) => [{ minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.accent, opacity: saving ? 0.5 : pressed ? 0.8 : 1 }]}><Text style={{ color: colors.onAccent, fontWeight: '600', fontSize: 15 }}>{saving ? t('common.saving') : t('common.save')}</Text></Pressable>
            </View>
          </View>
        </View>
      </BottomSheet>
  )
}

const styles = StyleSheet.create({
  sheetColumn: {
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  input: {
    minHeight: 42,
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
  },
  inputLarge: {
    minHeight: 50,
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    fontSize: 20,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  action: {
    flex: 1,
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
  },
})
