import type { ExerciseHistoryEntry, ExercisePRRecord } from '@powerlifting/types'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { fetchExerciseHistory, fetchExercisePRs } from './api'

export interface ExerciseHistoryViewProps {
  exerciseName: string
  excludeSessionId?: string
  onClose: () => void
}

interface HistoryData {
  entries: ExerciseHistoryEntry[]
  records: ExercisePRRecord[]
}

export function ExerciseHistoryView({ exerciseName, excludeSessionId, onClose }: ExerciseHistoryViewProps) {
  const colors = useThemeColors()
  const [data, setData] = useState<HistoryData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      setError(false)
      setData(null)
      try {
        const [entries, records] = await Promise.all([
          fetchExerciseHistory(exerciseName, excludeSessionId),
          fetchExercisePRs(exerciseName),
        ])
        if (!active) return
        setData({ entries, records })
      } catch {
        if (!active) return
        setError(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [exerciseName, excludeSessionId, reloadToken])

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          style={styles.backdropPress}
          onPress={onClose}
        />
        <View testID="exercise-history-sheet" style={[styles.sheet, { backgroundColor: colors.bgSurface }]}>
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]} numberOfLines={1}>
              {`${exerciseName} · ${t('sessions.exerciseHistory')}`}
            </Text>
            <Pressable
              accessibilityRole="button"
              testID="exercise-history-close"
              onPress={onClose}
              style={({ pressed }) => [styles.closeButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>{t('common.close')}</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            {loading ? (
              <View style={styles.centerBlock}>
                <ActivityIndicator color={colors.accent} />
                <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
              </View>
            ) : error ? (
              <View style={styles.centerBlock}>
                <Text style={{ color: colors.destructive, fontSize: 14 }}>{t('sessions.exerciseHistoryError')}</Text>
                <Pressable
                  accessibilityRole="button"
                  testID="exercise-history-retry"
                  onPress={() => { setReloadToken(token => token + 1) }}
                  style={({ pressed }) => [styles.retryButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
                >
                  <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{t('common.retry')}</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                  {t('sessions.exerciseHistoryRecent')}
                </Text>
                {data && data.entries.length > 0 ? (
                  data.entries.map((entry, entryIndex) => (
                    <View
                      key={`${entry.date}-${entryIndex}`}
                      testID={`exercise-history-row-${entryIndex}`}
                      style={[styles.historyRow, { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                    >
                      <Text style={[styles.historyDate, { color: colors.textMuted }, tabularNums]} numberOfLines={1}>
                        {entry.date}
                      </Text>
                      <Text style={[styles.historySummary, { color: colors.textPrimary }, tabularNums]} numberOfLines={1}>
                        {`${entry.sets}×${entry.reps ?? '?'}${entry.kg != null ? ` @ ${entry.kg} kg` : ''}`}
                      </Text>
                      <Text
                        style={[
                          styles.historyStatus,
                          { color: entry.status === 'failed' ? colors.destructive : colors.textSecondary },
                        ]}
                        numberOfLines={1}
                      >
                        {entry.status === 'failed' ? t('sessions.setStatus.failed') : t('sessions.setStatus.completed')}
                      </Text>
                    </View>
                  ))
                ) : (
                  <Text style={{ color: colors.textSecondary, fontSize: 14 }}>
                    {t('sessions.exerciseHistoryEmpty')}
                  </Text>
                )}

                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                  {t('sessions.exerciseHistoryPrs')}
                </Text>
                {data && data.records.length > 0 ? (
                  data.records.map((record, recordIndex) => (
                    <View
                      key={`${record.reps}-${recordIndex}`}
                      testID={`exercise-pr-row-${recordIndex}`}
                      style={[styles.historyRow, { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                    >
                      <Text style={[styles.prReps, { color: colors.textPrimary }, tabularNums]} numberOfLines={1}>
                        {`${record.reps} × ${record.kg} kg`}
                      </Text>
                      <Text style={[styles.historyDate, { color: colors.textMuted }, tabularNums]} numberOfLines={1}>
                        {record.date}
                      </Text>
                    </View>
                  ))
                ) : (
                  <Text style={{ color: colors.textSecondary, fontSize: 14 }}>
                    {t('sessions.exerciseHistoryPrsEmpty')}
                  </Text>
                )}
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  backdropPress: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 14,
    maxHeight: '85%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 10,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
    flexShrink: 1,
  },
  closeButton: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 10,
  },
  sheetBody: {
    padding: 16,
    paddingTop: 4,
    gap: 10,
    paddingBottom: 34,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    paddingBottom: 2,
  },
  centerBlock: {
    gap: 10,
    alignItems: 'center',
    paddingVertical: 18,
  },
  retryButton: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  historyDate: {
    fontSize: 12,
    flexShrink: 0,
  },
  historySummary: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  historyStatus: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 0,
  },
  prReps: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
})
