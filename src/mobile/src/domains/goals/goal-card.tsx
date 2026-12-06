import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type {
  AgeCategory,
  AthleteGoal,
  GoalPriority,
  GoalType,
  MasterFederation,
  UserCompetition,
} from '@powerlifting/types'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { ChoiceChips, NumberField, TextField } from '@/domains/competitions'
import { GOAL_PRIORITIES, GOAL_TYPES } from './model'

export function federationKey(federation: MasterFederation): string {
  if (typeof federation.sk === 'string' && federation.sk.length > 0) {
    const suffix = federation.sk.replace(/^FED#/, '')
    if (suffix) return suffix
  }
  return federation.pk || federation.name
}

const AGE_CLASSES: AgeCategory[] = ['open', 'subjunior', 'junior', 'master1', 'master2', 'master3', 'master4']

const AGE_CLASS_KEY: Record<AgeCategory, string> = {
  open: 'goals.age.open',
  subjunior: 'goals.age.subjunior',
  junior: 'goals.age.junior',
  master1: 'goals.age.master1',
  master2: 'goals.age.master2',
  master3: 'goals.age.master3',
  master4: 'goals.age.master4',
}

export interface GoalCardProps {
  goal: AthleteGoal
  readOnly?: boolean
  federations: MasterFederation[]
  competitions: UserCompetition[]
  weightClassPresets: number[]
  priorityKey: Record<GoalPriority, string>
  goalTypeKey: (type: GoalType) => string
  onUpdate: (patch: Partial<AthleteGoal>) => void
  onTypeChange: (type: GoalType) => void
  onRemove: () => void
}


export function GoalCard({
  goal,
  readOnly = false,
  federations,
  competitions,
  weightClassPresets,
  priorityKey,
  goalTypeKey,
  onUpdate,
  onTypeChange,
  onRemove,
}: GoalCardProps) {
  const colors = useThemeColors()
  const [expanded, setExpanded] = useState(false)
  const typeOptions = GOAL_TYPES.map((type) => ({ value: type, label: t(goalTypeKey(type) as StringKey) }))
  const priorityOptions = GOAL_PRIORITIES.map((priority) => ({
    value: priority,
    label: t(priorityKey[priority] as StringKey),
  }))
  const isQualify = goal.goal_type === 'qualify_for_federation'
  const isTotal = goal.goal_type === 'hit_total' || goal.goal_type === 'conservative_pr'
  const isMeet = goal.goal_type === 'peak_for_meet' || goal.goal_type === 'competition_exposure'

  return (
    <View
      testID={`goal-card-${goal.id}`}
      style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((current) => !current)}
        testID={`goal-toggle-${goal.id}`}
        style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
      >
        <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2}>
          {goal.title || t('goals.untitled')}
        </Text>
        <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
          {`${t(priorityKey[goal.priority] as StringKey)} · ${t(goalTypeKey(goal.goal_type) as StringKey)}`}
        </Text>
      </Pressable>

      {expanded ? (
        <View style={styles.body}>
          <TextField
            label={t('goals.title')}
            value={goal.title}
            onValueChange={(value) => onUpdate({ title: value })}
            disabled={readOnly}
            testID={`goal-title-${goal.id}`}
          />
          <ChoiceChips
            options={typeOptions}
            value={goal.goal_type}
            onSelect={(value) => onTypeChange(value)}
            disabled={readOnly}
            testID={`goal-type-${goal.id}`}
          />
          <ChoiceChips
            options={priorityOptions}
            value={goal.priority}
            onSelect={(value) => onUpdate({ priority: value as GoalPriority })}
            disabled={readOnly}
            testID={`goal-priority-${goal.id}`}
          />
          <TextField
            label={t('goals.targetDate')}
            value={goal.target_date ?? ''}
            onValueChange={(value) => onUpdate({ target_date: value || undefined })}
            disabled={readOnly}
            placeholder="YYYY-MM-DD"
            testID={`goal-date-${goal.id}`}
          />

          {isTotal ? (
            <View style={styles.row}>
              <NumberField
                label={t('goals.targetTotal')}
                value={goal.target_total_kg ?? null}
                onValueChange={(value) => onUpdate({ target_total_kg: value ?? undefined })}
                disabled={readOnly}
                testID={`goal-total-${goal.id}`}
              />
              <ChoiceChips
                options={weightClassPresets.map((value) => ({ value: String(value), label: String(value) }))}
                value={null}
                onSelect={() => undefined}
                disabled
                testID={`goal-weight-classes-${goal.id}`}
              />
            </View>
          ) : null}

          {goal.goal_type === 'improve_dots' ? (
            <NumberField
              label={t('goals.targetDots')}
              value={goal.target_dots ?? null}
              onValueChange={(value) => onUpdate({ target_dots: value ?? undefined })}
              disabled={readOnly}
              testID={`goal-dots-${goal.id}`}
            />
          ) : null}

          {goal.goal_type === 'improve_ipf_gl' ? (
            <NumberField
              label={t('goals.targetIpfGl')}
              value={goal.target_ipf_gl ?? null}
              onValueChange={(value) => onUpdate({ target_ipf_gl: value ?? undefined })}
              disabled={readOnly}
              testID={`goal-ipf-gl-${goal.id}`}
            />
          ) : null}

          {isMeet ? (
            <View style={styles.compBlock}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                {t('goals.targetCompetitions')}
              </Text>
              {competitions.length === 0 ? (
                <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                  {t('goals.noCompetitions')}
                </Text>
              ) : competitions.map((competition) => {
                const selected = (goal.target_competition_ids ?? []).includes(competition.master_id)
                return (
                  <Pressable
                    key={competition.master_id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected, disabled: readOnly }}
                    disabled={readOnly}
                    onPress={() => {
                      const current = goal.target_competition_ids ?? []
                      const next = selected
                        ? current.filter((id) => id !== competition.master_id)
                        : [...current, competition.master_id]
                      onUpdate({ target_competition_ids: next })
                    }}
                    testID={`goal-competition-${competition.master_id}`}
                    style={({ pressed }) => [
                      styles.compRow,
                      {
                        borderColor: selected ? colors.accent : colors.borderSubtle,
                        backgroundColor: selected ? colors.accentBlueDim : colors.bgElevated,
                        opacity: readOnly ? 0.5 : pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.compText,
                        { color: selected ? colors.accent : colors.textSecondary },
                      ]}
                      numberOfLines={2}
                    >
                      {competition.name}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          ) : null}

          {isQualify ? (
            <View style={styles.compBlock}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                {t('goals.federations')}
              </Text>
              {federations.length === 0 ? (
                <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                  {t('goals.noFederations')}
                </Text>
              ) : federations.map((federation) => {
                const key = federationKey(federation)
                const selected = (goal.target_federation_ids ?? []).includes(key)
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected, disabled: readOnly }}
                    disabled={readOnly}
                    onPress={() => {
                      const current = goal.target_federation_ids ?? []
                      const next = selected
                        ? current.filter((id) => id !== key)
                        : [...current, key]
                      onUpdate({ target_federation_ids: next })
                    }}
                    testID={`goal-federation-${key}`}
                    style={({ pressed }) => [
                      styles.compRow,
                      {
                        borderColor: selected ? colors.accent : colors.borderSubtle,
                        backgroundColor: selected ? colors.accentBlueDim : colors.bgElevated,
                        opacity: readOnly ? 0.5 : pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.compText,
                        { color: selected ? colors.accent : colors.textSecondary },
                      ]}
                      numberOfLines={2}
                    >
                      {federation.abbreviation || federation.name}
                    </Text>
                  </Pressable>
                )
              })}
              <ChoiceChips
                options={AGE_CLASSES.map((value) => ({ value, label: t(AGE_CLASS_KEY[value] as StringKey) }))}
                value={goal.age_class ?? 'open'}
                onSelect={(value) => onUpdate({ age_class: value as AgeCategory })}
                disabled={readOnly}
                testID={`goal-age-class-${goal.id}`}
              />
            </View>
          ) : null}

          <TextField
            label={t('goals.notes')}
            value={goal.notes ?? ''}
            onValueChange={(value) => onUpdate({ notes: value })}
            disabled={readOnly}
            multiline
            testID={`goal-notes-${goal.id}`}
          />

          <Pressable
            accessibilityRole="button"
            testID={`goal-remove-${goal.id}`}
            disabled={readOnly}
            onPress={onRemove}
            style={({ pressed }) => [
              styles.removeButton,
              { borderColor: colors.destructive, opacity: readOnly ? 0.5 : pressed ? 0.85 : 1 },
            ]}
          >
            <Text style={{ color: colors.destructive, fontSize: 13, fontWeight: '700' }}>
              {t('common.delete')}
            </Text>
          </Pressable>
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
  title: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 21,
  },
  meta: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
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
  compBlock: {
    gap: 6,
  },
  compRow: {
    minHeight: 40,
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  compText: {
    fontSize: 13,
    fontWeight: '600',
  },
  removeButton: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
