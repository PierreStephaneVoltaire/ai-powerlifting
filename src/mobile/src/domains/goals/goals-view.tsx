import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import type { AthleteGoal, GoalPriority, GoalType, MasterFederation, UserCompetition } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { useEntry } from '@/domains/entry'
import { fetchFederations } from '@/domains/federations'
import { fetchUserCompetitions, targetableCompetitions } from '@/domains/competitions'
import { useThemeColors } from '@/theme/colors'
import { fetchGoals, updateGoals } from './api'
import {
  changeGoalType,
  goalTypeKey,
  makeGoal,
  normalizeGoalDraft,
  WEIGHT_CLASS_PRESETS,
} from './model'
import { GoalCard } from './goal-card'

const PRIORITY_KEY: Record<GoalPriority, string> = {
  primary: 'goals.priority.primary',
  secondary: 'goals.priority.secondary',
  optional: 'goals.priority.optional',
}

export function GoalsView() {
  const colors = useThemeColors()
  const { readOnly } = useEntry()
  const [goals, setGoals] = useState<AthleteGoal[]>([])
  const [federations, setFederations] = useState<MasterFederation[]>([])
  const [competitions, setCompetitions] = useState<UserCompetition[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      setError(false)
      try {
        const [rows, federationRows, competitionRows] = await Promise.all([
          fetchGoals(),
          fetchFederations().catch(() => [] as MasterFederation[]),
          fetchUserCompetitions().catch(() => [] as UserCompetition[]),
        ])
        if (!active) return
        setGoals(rows)
        setFederations(federationRows)
        setCompetitions(competitionRows)
        setDirty(false)
      } catch {
        if (!active) return
        setError(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [reloadToken])

  const updateGoal = useCallback((goalId: string, patch: Partial<AthleteGoal>) => {
    setGoals((previous) => previous.map((goal) => (goal.id === goalId ? { ...goal, ...patch } : goal)))
    setDirty(true)
  }, [])

  const handleGoalTypeChange = useCallback((goalId: string, nextType: GoalType) => {
    setGoals((previous) => previous.map((goal) => (
      goal.id === goalId ? changeGoalType(goal, nextType) : goal
    )))
    setDirty(true)
  }, [])

  const addGoal = useCallback(() => {
    setGoals((previous) => [...previous, makeGoal()])
    setDirty(true)
  }, [])

  const removeGoal = useCallback((goalId: string) => {
    setGoals((previous) => previous.filter((goal) => goal.id !== goalId))
    setDirty(true)
  }, [])

  const save = useCallback(async () => {
    if (saving) return
    setSaving(true)
    setSaveFailed(false)
    try {
      await updateGoals(goals.map(normalizeGoalDraft))
      setDirty(false)
    } catch {
      setSaveFailed(true)
    } finally {
      setSaving(false)
    }
  }, [goals, saving])

  const targetable = useMemo(() => targetableCompetitions(competitions), [competitions])

  const toolbar = (
    <View style={[styles.toolbar, { backgroundColor: colors.bgSurface, borderBottomColor: colors.borderSubtle }]}>
      <Text style={[styles.hint, { color: colors.textSecondary }]}>
        {t('goals.heading')}
      </Text>
      <View style={styles.toolbarActions}>
        <Pressable
          accessibilityRole="button"
          testID="goals-add"
          disabled={readOnly}
          onPress={addGoal}
          style={({ pressed }) => [
            styles.toolbarButton,
            { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle, opacity: readOnly ? 0.5 : pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{t('goals.addGoal')}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          testID="goals-save"
          disabled={readOnly || !dirty || saving}
          onPress={() => void save()}
          style={({ pressed }) => [
            styles.toolbarButton,
            { backgroundColor: colors.accent, opacity: readOnly || !dirty || saving ? 0.5 : pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={{ color: colors.onAccent, fontSize: 13, fontWeight: '700' }}>
            {saving ? t('common.saving') : dirty ? t('common.save') : t('common.saved')}
          </Text>
        </Pressable>
      </View>
    </View>
  )

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      {toolbar}
      {loading ? (
        <View style={styles.centerBlock}>
          <ActivityIndicator color={colors.accent} />
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
        </View>
      ) : error ? (
        <View style={styles.centerBlock}>
          <Text style={{ color: colors.destructive, fontSize: 14 }}>{t('goals.loadFailed')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="goals-retry"
            onPress={() => setReloadToken((token) => token + 1)}
            style={({ pressed }) => [styles.retryButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      ) : goals.length === 0 ? (
        <View style={styles.centerBlock}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>
            {t('goals.empty')}
          </Text>
        </View>
      ) : (
        <FlatList
          data={goals}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <GoalCard
              goal={item}
              readOnly={readOnly}
              federations={federations}
              competitions={targetable}
              weightClassPresets={WEIGHT_CLASS_PRESETS}
              priorityKey={PRIORITY_KEY}
              goalTypeKey={goalTypeKey}
              onUpdate={(patch) => updateGoal(item.id, patch)}
              onTypeChange={(nextType) => handleGoalTypeChange(item.id, nextType)}
              onRemove={() => removeGoal(item.id)}
            />
          )}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
          keyboardDismissMode="on-drag"
          ListFooterComponent={saveFailed ? (
            <Text style={{ color: colors.destructive, fontSize: 13, textAlign: 'center' }}>
              {t('goals.saveFailed')}
            </Text>
          ) : undefined}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  toolbar: {
    padding: 16,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  hint: {
    fontSize: 13,
    lineHeight: 18,
  },
  toolbarActions: {
    flexDirection: 'row',
    gap: 8,
  },
  toolbarButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  centerBlock: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 24,
  },
  retryButton: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  list: {
    padding: 16,
    gap: 12,
    paddingBottom: 32,
  },
})
