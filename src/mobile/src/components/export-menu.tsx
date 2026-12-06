import { useCallback, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { runExport, type RunExportOutcome } from '@/domains/exports/export-actions'
import type { ExportFormat, ExportKind, ExportWindow } from '@/domains/exports/api'

export interface ExportMenuProps {
  visible: boolean
  onClose: () => void
  kind?: ExportKind
  blockKey?: string
  window?: ExportWindow | null
  athletePk?: string | null
  athleteOptions?: { value: string; label: string }[]
  onOutcome?: (outcome: RunExportOutcome) => void
  testID?: string
}

const FORMATS: ExportFormat[] = ['xlsx', 'markdown', 'pdf']

export function ExportMenu({
  visible,
  onClose,
  kind = 'program',
  blockKey,
  window: exportWindow,
  athletePk,
  athleteOptions,
  onOutcome,
  testID = 'export-menu',
}: ExportMenuProps) {
  const colors = useThemeColors()
  const [sessionKey, setSessionKey] = useState(0)
  const [format, setFormat] = useState<ExportFormat>('xlsx')
  const [athlete, setAthlete] = useState<string | null>(athletePk ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<RunExportOutcome | null>(null)

  const reset = useCallback(() => {
    setSessionKey(key => key + 1)
    setFormat('xlsx')
    setAthlete(athletePk ?? null)
    setBusy(false)
    setError(null)
    setDone(null)
  }, [athletePk])

  const close = useCallback(() => {
    if (busy) return
    reset()
    onClose()
  }, [busy, onClose, reset])

  const start = useCallback(async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      const outcome = await runExport({ kind, format, athletePk: athlete, blockKey, window: exportWindow })
      if (outcome.status === 'expired') {
        setError(t('exports.expired'))
        return
      }
      setDone(outcome)
      onOutcome?.(outcome)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('exports.failed'))
    } finally {
      setBusy(false)
    }
  }, [busy, kind, format, athlete, blockKey, exportWindow, onOutcome])

  if (!visible) return null

  return (
    <Modal visible animationType="slide" transparent onRequestClose={close}>
      <View style={styles.backdrop}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} style={styles.backdropPress} onPress={close} />
        <View style={[styles.sheet, { backgroundColor: colors.bgSurface }]} testID={testID} key={sessionKey}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetBody}>
            <View style={styles.header}>
              <Text style={[styles.title, { color: colors.textPrimary }]}>{t('exports.title')}</Text>
              <Pressable
                accessibilityRole="button"
                testID={`${testID}-close`}
                onPress={close}
                disabled={busy}
                style={({ pressed }) => [styles.closeButton, { backgroundColor: colors.bgElevated, opacity: busy ? 0.5 : pressed ? 0.85 : 1 }]}
              >
                <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{t('common.close')}</Text>
              </Pressable>
            </View>

            {error ? (
              <View style={[styles.banner, { borderColor: colors.destructive }]} testID={`${testID}-error`}>
                <Text style={{ color: colors.destructive, fontSize: 13 }}>{error}</Text>
              </View>
            ) : null}
            {done ? (
              <View style={[styles.banner, { borderColor: colors.statusCompleted }]} testID={`${testID}-done`}>
                <Text style={{ color: colors.statusCompleted, fontSize: 13 }}>
                  {done.status === 'shared' ? t('exports.shared', { filename: done.result?.filename ?? '' }) : t('exports.saved', { filename: done.result?.filename ?? '' })}
                </Text>
              </View>
            ) : null}

            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('exports.formatLabel')}</Text>
            <View style={styles.chipRow}>
              {FORMATS.map(option => {
                const active = format === option
                return (
                  <Pressable
                    key={option}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    testID={`${testID}-format-${option}`}
                    disabled={busy}
                    onPress={() => setFormat(option)}
                    style={({ pressed }) => [
                      styles.chip,
                      { backgroundColor: active ? colors.accent : colors.bgElevated, opacity: busy ? 0.5 : pressed ? 0.85 : 1 },
                    ]}
                  >
                    <Text style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
                      {t(`exports.format.${option}` as 'exports.format.xlsx')}
                    </Text>
                  </Pressable>
                )
              })}
            </View>

            {athleteOptions && athleteOptions.length > 0 ? (
              <>
                <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('exports.athlete')}</Text>
                <View style={styles.chipRow}>
                  {athleteOptions.map(option => {
                    const active = athlete === option.value
                    return (
                      <Pressable
                        key={option.value}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        testID={`${testID}-athlete-${option.value}`}
                        disabled={busy}
                        onPress={() => setAthlete(option.value)}
                        style={({ pressed }) => [
                          styles.chip,
                          { backgroundColor: active ? colors.accent : colors.bgElevated, opacity: busy ? 0.5 : pressed ? 0.85 : 1 },
                        ]}
                      >
                        <Text style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 13, fontWeight: '600' }} numberOfLines={1}>
                          {option.label}
                        </Text>
                      </Pressable>
                    )
                  })}
                </View>
              </>
            ) : null}

            <Pressable
              accessibilityRole="button"
              testID={`${testID}-download`}
              disabled={busy}
              onPress={() => { void start() }}
              style={({ pressed }) => [
                styles.downloadButton,
                { backgroundColor: colors.accent, opacity: busy ? 0.6 : pressed ? 0.85 : 1 },
              ]}
            >
              {busy ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <Text style={{ color: colors.onAccent, fontSize: 14, fontWeight: '700' }}>{t('exports.download')}</Text>
              )}
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },
  backdropPress: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '70%',
  },
  sheetBody: {
    padding: 16,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  closeButton: {
    minHeight: 32,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  banner: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 36,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  downloadButton: {
    minHeight: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 4,
  },
})
