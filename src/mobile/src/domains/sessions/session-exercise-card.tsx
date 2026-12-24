import type { Exercise, ExerciseSetData, SetStatus } from '@powerlifting/types'
import { useState } from 'react'
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { MenuView, type MenuAction } from '@expo/ui/community/menu'
import { t } from '@/i18n/strings'
import { distanceUnit, formatDistanceNumber, formatWeightNumber, type WeightUnit } from '@/lib/units'
import { useWeightUnit } from '@/domains/settings'
import { useThemeColors, tabularNums, type ThemeColors } from '@/theme/colors'
import { AppIcon } from '@/ui/app-icon'
import { SurfaceCard } from '@/ui/surface-card'
import { normalizeFailedSetReasons, normalizeSetData, normalizeSetStatuses } from './api'
import { formatPlannedPrescription, type PlannedExerciseAlternative } from './session-plan'
import { trimmedCoachCue, visibleSubstitutes } from './session-plan-visibility'
import { draftSetIndexes, hasStraightSets } from './set-data'
import { failedSetReasonSummary, FAILED_SET_REASON_LABEL_KEYS, SET_STATUS_LABEL_KEYS, SET_STATUS_ORDER, displaySetStatus } from './set-status-model'

export interface SessionExerciseCardProps {
  exercise: Exercise
  exerciseIndex: number
  disabled: boolean
  sessionCompleted: boolean
  draftFor: (key: string) => string
  onDraftChange: (key: string, text: string) => void
  onSetChange: (exerciseIndex: number, setIndex: number, patch: Partial<ExerciseSetData>) => void
  onStatusChange: (exerciseIndex: number, setIndex: number, status: SetStatus) => void
  onRequestReasons: (exerciseIndex: number, setIndex: number) => void
  onHistoryPress?: () => void
  onAutoRegulatePress?: () => void
  onToolkitPress?: () => void
  onAssistantPress?: () => void
  onNameChange?: (exerciseIndex: number, name: string) => void
  exerciseNames?: string[]
  onSetsChange?: (exerciseIndex: number, sets: number) => void
  onRepModeChange?: (exerciseIndex: number, mode: RepMode) => void
  onNotesChange?: (exerciseIndex: number, notes: string) => void
  onMove?: (exerciseIndex: number, direction: -1 | 1) => void
  onRemove?: (exerciseIndex: number) => void
  isFirst?: boolean
  isLast?: boolean
  active?: boolean
  coachNotes?: string
  substitutes?: PlannedExerciseAlternative[]
  swapping?: boolean
  onSwapSubstitute?: (alternativeIndex: number) => void
}

export type RepMode = 'reps' | 'amrap' | 'minutes' | 'seconds'

const REP_MODES: RepMode[] = ['reps', 'amrap', 'minutes', 'seconds']

function repModeLabelKey(mode: RepMode) {
  if (mode === 'amrap') return 'sessions.repModeAmrap' as const
  if (mode === 'minutes') return 'sessions.repModeMinutes' as const
  if (mode === 'seconds') return 'sessions.repModeSeconds' as const
  return 'sessions.repModeReps' as const
}

function currentRepMode(exercise: Exercise): RepMode {
  if (exercise.rep_mode === 'amrap') return 'amrap'
  if (exercise.rep_unit === 'minutes' || exercise.rep_unit === 'seconds') return exercise.rep_unit
  return 'reps'
}

function isCardio(exercise: Exercise): boolean {
  return exercise.distance_km != null || exercise.load_source === 'distance' || exercise.load_type === 'distance'
}

type Discipline = 'squat' | 'bench' | 'deadlift'

function disciplineFor(exercise: Exercise): Discipline | null {
  const name = exercise.name.toLowerCase()
  if (name.includes('squat')) return 'squat'
  if (name.includes('bench') || name.includes('press') || name.includes('chest') || name.includes('pec')) return 'bench'
  if (name.includes('deadlift') || name.includes('dead lift') || name.includes('clean') || name.includes('snatch')) return 'deadlift'
  return null
}

function statusPalette(status: SetStatus, colors: ThemeColors): { background: string; text: string; border: string } {
  if (status === 'completed') return { background: colors.statusCompletedDim, text: colors.statusCompleted, border: colors.statusCompleted }
  if (status === 'failed') return { background: colors.statusFailedDim, text: colors.statusFailed, border: colors.statusFailed }
  if (status === 'skipped') return { background: colors.statusSkippedDim, text: colors.statusSkipped, border: colors.statusSkipped }
  return { background: 'transparent', text: colors.textMuted, border: colors.borderSubtle }
}

function statusIcon(status: SetStatus): { ios: 'checkmark' | 'xmark' | 'minus' | 'circle'; android: 'check' | 'close' | 'remove' | 'circle' } {
  if (status === 'completed') return { ios: 'checkmark', android: 'check' }
  if (status === 'failed') return { ios: 'xmark', android: 'close' }
  if (status === 'skipped') return { ios: 'minus', android: 'remove' }
  return { ios: 'circle', android: 'circle' }
}

function targetText(set: ExerciseSetData, unit: WeightUnit): string {
  const weight = formatWeightNumber(set.kg, unit)
  const reps = set.reps ?? null
  const rpe = set.rpe ?? null
  if (weight === '--' && reps === null) return '--'
  const parts: string[] = []
  if (weight !== '--') parts.push(weight)
  if (reps !== null) parts.push(`× ${reps}`)
  if (rpe !== null) parts.push(`@${rpe}`)
  return parts.join(' ')
}

export function SessionExerciseCard({
  exercise,
  exerciseIndex,
  disabled,
  sessionCompleted,
  draftFor,
  onDraftChange,
  onStatusChange,
  onRequestReasons,
  onHistoryPress,
  onAutoRegulatePress,
  onToolkitPress,
  onAssistantPress,
  onNameChange,
  exerciseNames = [],
  onSetsChange,
  onRepModeChange,
  onNotesChange,
  onMove,
  onRemove,
  isFirst = false,
  isLast = false,
  active = false,
  coachNotes,
  substitutes,
  swapping = false,
  onSwapSubstitute,
}: SessionExerciseCardProps) {
  const [editingName, setEditingName] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [focusedSet, setFocusedSet] = useState<number | null>(null)
  const [noteOpen, setNoteOpen] = useState(() => Boolean(exercise.notes?.trim()))
  const [straight, setStraight] = useState(() => hasStraightSets(normalizeSetData(exercise)))
  const colors = useThemeColors()
  const { unit } = useWeightUnit()
  const setData = normalizeSetData(exercise)
  const statuses = normalizeSetStatuses(exercise, sessionCompleted)
  const failedReasons = normalizeFailedSetReasons(exercise, statuses)
  const discipline = disciplineFor(exercise)
  const disciplineColor =
    discipline === 'squat' ? colors.liftSquat
    : discipline === 'bench' ? colors.liftBench
    : discipline === 'deadlift' ? colors.liftDeadlift
    : colors.textMuted
  const repMode = currentRepMode(exercise)
  const cardio = isCardio(exercise)
  const distanceLabel = distanceUnit(unit)
  const pinnedCue = trimmedCoachCue(coachNotes)
  const subList = visibleSubstitutes(substitutes)

  const menuActions: MenuAction[] = []
  if (onAutoRegulatePress) menuActions.push({ id: 'auto-regulate', title: t('sessions.autoRegulationAction') })
  if (onToolkitPress) menuActions.push({ id: 'toolkit', title: t('sessions.plateCalculator') })
  if (onAssistantPress) menuActions.push({ id: 'assistant', title: t('more.assistant') })
  if (onRepModeChange && !disabled) {
    menuActions.push({
      id: 'rep-mode-group',
      title: t('sessions.repMode'),
      displayInline: true,
      subactions: REP_MODES.map(mode => ({
        id: `rep-mode-${mode}`,
        title: t(repModeLabelKey(mode)),
        state: mode === repMode ? ('on' as const) : ('off' as const),
      })),
    })
  }
  if (onSetsChange && !disabled && exercise.sets > 1) {
    menuActions.push({ id: 'layout', title: straight ? t('sessions.perSet') : t('sessions.straightSets') })
  }
  if (onNotesChange && !disabled) {
    menuActions.push({ id: 'note', title: exercise.notes?.trim() ? t('sessions.editNote') : t('sessions.addNote') })
  }
  if (!disabled && onMove) {
    menuActions.push({ id: 'move-up', title: t('sessions.moveUp'), attributes: { disabled: isFirst } })
    menuActions.push({ id: 'move-down', title: t('sessions.moveDown'), attributes: { disabled: isLast } })
  }
  if (!disabled && onRemove) menuActions.push({ id: 'remove', title: t('common.delete'), attributes: { destructive: true } })

  const runMenuAction = (id: string) => {
    if (id.startsWith('rep-mode-')) {
      onRepModeChange?.(exerciseIndex, id.replace('rep-mode-', '') as RepMode)
      return
    }
    if (id === 'auto-regulate') onAutoRegulatePress?.()
    else if (id === 'toolkit') onToolkitPress?.()
    else if (id === 'assistant') onAssistantPress?.()
    else if (id === 'layout') setStraight(previous => !previous)
    else if (id === 'note') setNoteOpen(true)
    else if (id === 'move-up') onMove?.(exerciseIndex, -1)
    else if (id === 'move-down') onMove?.(exerciseIndex, 1)
    else if (id === 'remove') {
      Alert.alert(t('sessions.removeExerciseTitle'), exercise.name || undefined, [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('common.yesDelete'), style: 'destructive', onPress: () => onRemove?.(exerciseIndex) },
      ])
    }
  }

  return (
    <SurfaceCard
      testID={`session-exercise-${exerciseIndex}`}
      style={[styles.card, active ? { borderWidth: 1.5, borderColor: colors.accent } : null]}
    >
      <View style={styles.cardHeader}>
        <View style={[styles.disciplineDot, { backgroundColor: disciplineColor }]} />
        <View style={styles.headerText}>
          {onNameChange && !disabled ? (
            <TextInput
              value={exercise.name}
              onChangeText={text => onNameChange(exerciseIndex, text)}
              onFocus={() => setEditingName(true)}
              onBlur={() => setEditingName(false)}
              placeholder={t('sessions.exerciseNamePlaceholder')}
              placeholderTextColor={colors.textMuted}
              testID={`exercise-name-${exerciseIndex}`}
              style={[styles.exerciseName, styles.nameInput, { color: colors.textPrimary }]}
            />
          ) : (
            <Text style={[styles.exerciseName, { color: colors.textPrimary }]} numberOfLines={2}>
              {exercise.name}
            </Text>
          )}
          <Text style={[styles.headerMeta, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>
            {`${exercise.sets} × ${exercise.reps ?? '--'}${exercise.rpe_target != null ? ` · RPE ${exercise.rpe_target}` : ''} · ${t(repModeLabelKey(repMode))}`}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={collapsed ? t('common.showMore') : t('common.close')}
          testID={`exercise-collapse-${exerciseIndex}`}
          hitSlop={8}
          onPress={() => setCollapsed(previous => !previous)}
          style={({ pressed }) => [styles.headerButton, { opacity: pressed ? 0.7 : 1 }]}
        >
          <AppIcon
            ios={collapsed ? 'chevron.down' : 'chevron.up'}
            android={collapsed ? 'expand_more' : 'expand_less'}
            size={18}
            color={colors.textSecondary}
          />
        </Pressable>
      </View>

      {editingName && exercise.name.trim() ? exerciseNames
        .filter(name => name.toLowerCase().includes(exercise.name.trim().toLowerCase()) && name.toLowerCase() !== exercise.name.trim().toLowerCase())
        .slice(0, 5)
        .map(name => (
          <Pressable key={name} accessibilityRole="button" onPress={() => { onNameChange?.(exerciseIndex, name); setEditingName(false) }}>
            <Text style={{ color: colors.accent, paddingVertical: 8 }}>{name}</Text>
          </Pressable>
        )) : null}

      {pinnedCue ? (
        <View
          testID={`exercise-coach-cue-${exerciseIndex}`}
          style={[
            styles.coachCueBox,
            {
              backgroundColor: colors.accentBlueDim,
              borderLeftColor: colors.accent,
              borderColor: colors.borderSubtle,
            },
          ]}
        >
          <View style={styles.coachCueHeader}>
            <AppIcon ios="pin.fill" android="push_pin" size={12} color={colors.accent} />
            <Text style={[styles.coachCueLabel, { color: colors.accent }]}>{t('sessions.coachCue')}</Text>
          </View>
          <Text style={[styles.coachCueText, { color: colors.textPrimary }]}>{pinnedCue}</Text>
        </View>
      ) : null}

      {subList.length > 0 ? (
        <View style={styles.substitutesRow} testID={`exercise-substitutes-${exerciseIndex}`}>
          <Text style={[styles.substitutesLabel, { color: colors.textMuted }]}>{t('sessions.substitutesLabel')}</Text>
          <View style={styles.substitutesList}>
            {subList.map((substitute, subIndex) => {
              const inactive = disabled || swapping || !onSwapSubstitute
              return (
                <Pressable
                  key={`${substitute.id ?? substitute.name}-${subIndex}`}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: inactive, busy: swapping }}
                  testID={`exercise-swap-${exerciseIndex}-${subIndex}`}
                  disabled={inactive}
                  onPress={() => onSwapSubstitute?.(subIndex)}
                  style={({ pressed }) => [
                    styles.substituteChip,
                    {
                      backgroundColor: colors.bgElevated,
                      borderColor: colors.borderSubtle,
                      opacity: inactive ? 0.55 : pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <AppIcon ios="arrow.left.arrow.right" android="swap_horiz" size={13} color={colors.accent} />
                  <Text style={[styles.substituteName, { color: colors.textPrimary }]} numberOfLines={1}>
                    {substitute.name}
                  </Text>
                  <Text style={[styles.substituteMeta, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>
                    {formatPlannedPrescription(substitute, unit)}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </View>
      ) : null}

      {!collapsed ? (
        <View style={styles.body}>
          <View style={styles.gridHeader}>
            <Text style={[styles.setNumber, { color: colors.textMuted }]} numberOfLines={1}>
              {t('sessions.setLabel')}
            </Text>
            <Text style={[styles.targetHeader, { color: colors.textMuted }]} numberOfLines={1}>
              {t('sessions.targetLast')}
            </Text>
            <View style={styles.capsuleHeader}>
              <Text style={[styles.capsuleLabel, { color: colors.textMuted }]} numberOfLines={1}>{cardio ? distanceLabel : repMode === 'minutes' ? 'Min' : repMode === 'seconds' ? 'Sec' : unit}</Text>
              <Text style={[styles.capsuleLabel, { color: colors.textMuted }]} numberOfLines={1}>{t('sessions.repsLabel')}</Text>
              <Text style={[styles.capsuleLabel, { color: colors.textMuted }]} numberOfLines={1}>{t('sessions.rpeLabel')}</Text>
            </View>
            <Text style={[styles.statusHeader, { color: colors.textMuted }]} numberOfLines={1}>{'✓'}</Text>
          </View>

          {setData.map((set, setIndex) => {
            const status = statuses[setIndex] ?? 'pending'
            const shownStatus = displaySetStatus(status, sessionCompleted)
            const palette = statusPalette(shownStatus, colors)
            const icon = statusIcon(shownStatus)
            const actions: MenuAction[] = SET_STATUS_ORDER.map(option => ({
              id: option,
              title: t(SET_STATUS_LABEL_KEYS[option]),
              state: option === shownStatus ? ('on' as const) : ('off' as const),
            }))
            if (status === 'failed') {
              actions.push({ id: 'edit-reasons', title: t('sessions.failureReasons.edit') })
            }
            const rowTint = shownStatus === 'completed'
              ? colors.statusCompletedDim
              : shownStatus === 'failed'
                ? colors.statusFailedDim
                : shownStatus === 'skipped'
                  ? colors.statusSkippedDim
                  : 'transparent'
            return (
              <View key={setIndex} style={styles.setBlock} testID={`session-set-${exerciseIndex}-${setIndex}`}>
                <View style={[styles.setRow, rowTint !== 'transparent' && { backgroundColor: rowTint }]}>
                  <Text style={[styles.setNumber, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>
                    {setIndex + 1}
                  </Text>
                  <Text style={[styles.targetText, { color: colors.textSecondary }, tabularNums]} numberOfLines={1}>
                    {targetText(set, unit)}
                  </Text>
                  <View style={[styles.capsule, { backgroundColor: colors.bgBase, borderColor: focusedSet === setIndex ? colors.accent : colors.borderSubtle }]}>
                    <TextInput
                      value={draftFor(`${exerciseIndex}:${setIndex}:${cardio ? 'distance_km' : 'kg'}`)}
                      onChangeText={text => { draftSetIndexes(setData.length, setIndex, straight).forEach(index => onDraftChange(`${exerciseIndex}:${index}:${cardio ? 'distance_km' : 'kg'}`, text)) }}
                      editable={!disabled}
                      keyboardType="decimal-pad"
                      placeholder="--"
                      placeholderTextColor={colors.textMuted}
                      accessibilityLabel={`${cardio ? distanceLabel : unit} ${setIndex + 1}`}
                      onFocus={() => setFocusedSet(setIndex)}
                      onBlur={() => setFocusedSet(current => current === setIndex ? null : current)}
                      style={[styles.capsuleInput, styles.capsuleInputWeight, { color: colors.textPrimary }, tabularNums]}
                    />
                    <View style={[styles.capsuleDivider, { backgroundColor: colors.borderSubtle }]} />
                    <TextInput
                      value={draftFor(`${exerciseIndex}:${setIndex}:reps`)}
                      onChangeText={text => { draftSetIndexes(setData.length, setIndex, straight).forEach(index => onDraftChange(`${exerciseIndex}:${index}:reps`, text)) }}
                      editable={!disabled}
                      keyboardType="number-pad"
                      placeholder="--"
                      placeholderTextColor={colors.textMuted}
                      accessibilityLabel={`${t('sessions.repsLabel')} ${setIndex + 1}`}
                      onFocus={() => setFocusedSet(setIndex)}
                      onBlur={() => setFocusedSet(current => current === setIndex ? null : current)}
                      style={[styles.capsuleInput, { color: colors.textPrimary }, tabularNums]}
                    />
                    <View style={[styles.capsuleDivider, { backgroundColor: colors.borderSubtle }]} />
                    <TextInput
                      value={draftFor(`${exerciseIndex}:${setIndex}:rpe`)}
                      onChangeText={text => { draftSetIndexes(setData.length, setIndex, straight).forEach(index => onDraftChange(`${exerciseIndex}:${index}:rpe`, text)) }}
                      editable={!disabled}
                      keyboardType="decimal-pad"
                      placeholder="--"
                      placeholderTextColor={colors.textMuted}
                      accessibilityLabel={`${t('sessions.rpeLabel')} ${setIndex + 1}`}
                      onFocus={() => setFocusedSet(setIndex)}
                      onBlur={() => setFocusedSet(current => current === setIndex ? null : current)}
                      style={[styles.capsuleInput, { color: colors.textPrimary }, tabularNums]}
                    />
                  </View>
                  <View style={styles.statusColumn}>
                    <MenuView
                      title={`${t('sessions.setStatus.label')} ${setIndex + 1}`}
                      actions={actions}
                      shouldOpenOnLongPress={shownStatus === 'pending'}
                      onPressAction={event => {
                        const id = event.nativeEvent.event
                        if (id === 'edit-reasons') {
                          onRequestReasons(exerciseIndex, setIndex)
                          return
                        }
                        if (id === 'completed' || id === 'pending' || id === 'failed' || id === 'skipped') {
                          onStatusChange(exerciseIndex, setIndex, id)
                          if (id === 'failed') onRequestReasons(exerciseIndex, setIndex)
                        }
                      }}
                      testID={`set-status-${exerciseIndex}-${setIndex}`}
                    >
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${t('sessions.setStatus.label')} ${setIndex + 1}: ${t(SET_STATUS_LABEL_KEYS[shownStatus])}`}
                        disabled={disabled}
                        onPress={() => {
                          if (status === 'pending') onStatusChange(exerciseIndex, setIndex, 'completed')
                        }}
                        style={({ pressed }) => [
                          styles.statusCircle,
                          { backgroundColor: palette.background, borderColor: palette.border, opacity: disabled ? 0.5 : pressed ? 0.7 : 1 },
                        ]}
                      >
                        <AppIcon ios={icon.ios} android={icon.android} size={18} color={palette.text} weight="bold" />
                      </Pressable>
                    </MenuView>
                  </View>
                </View>
                {status === 'failed' && failedReasons[setIndex]?.length ? (
                  <Text style={[styles.reasonText, { color: colors.destructive }]} numberOfLines={2}>
                    {failedSetReasonSummary(failedReasons[setIndex], reason => t(FAILED_SET_REASON_LABEL_KEYS[reason]))}
                  </Text>
                ) : null}
              </View>
            )
          })}

          {noteOpen && onNotesChange ? (
            <TextInput
              value={exercise.notes ?? ''}
              onChangeText={text => onNotesChange(exerciseIndex, text)}
              editable={!disabled}
              multiline
              placeholder={t('sessions.exerciseNotesPlaceholder')}
              placeholderTextColor={colors.textMuted}
              testID={`exercise-notes-${exerciseIndex}`}
              style={[styles.notesInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
            />
          ) : null}
        </View>
      ) : null}

      <View style={styles.footer}>
        {!disabled && onSetsChange ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('sessions.addSet')}
            testID={`exercise-add-set-${exerciseIndex}`}
            onPress={() => onSetsChange(exerciseIndex, exercise.sets + 1)}
            style={({ pressed }) => [styles.footerButton, { opacity: pressed ? 0.7 : 1 }]}
          >
            <AppIcon ios="plus" android="add" size={15} color={colors.accent} />
            <Text style={[styles.footerText, { color: colors.accent }]}>{t('sessions.addSet')}</Text>
          </Pressable>
        ) : null}
        {onHistoryPress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('sessions.exerciseHistory')}
            testID={`exercise-history-${exerciseIndex}`}
            onPress={onHistoryPress}
            style={({ pressed }) => [styles.footerButton, { opacity: pressed ? 0.7 : 1 }]}
          >
            <AppIcon ios="clock.arrow.circlepath" android="history" size={15} color={colors.accent} />
            <Text style={[styles.footerText, { color: colors.accent }]}>{t('sessions.exerciseHistory')}</Text>
          </Pressable>
        ) : null}
        <View style={styles.footerSpacer} />
        {menuActions.length > 0 ? (
          <MenuView
            title={exercise.name || t('sessions.exerciseNamePlaceholder')}
            actions={menuActions}
            onPressAction={event => runMenuAction(event.nativeEvent.event)}
            testID={`exercise-menu-${exerciseIndex}`}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('sessions.moreActions')}
              hitSlop={6}
              style={({ pressed }) => [styles.headerButton, { opacity: pressed ? 0.7 : 1 }]}
            >
              <AppIcon ios="ellipsis.circle" android="more_horiz" size={20} color={colors.accent} />
            </Pressable>
          </MenuView>
        ) : null}
      </View>
    </SurfaceCard>
  )
}

const styles = StyleSheet.create({
  card: {
    gap: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  disciplineDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  headerText: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  exerciseName: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 21,
  },
  headerMeta: {
    fontSize: 12,
  },
  headerButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameInput: {
    padding: 0,
  },
  body: {
    gap: 6,
  },
  gridHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 2,
  },
  setNumber: {
    width: 22,
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
  },
  targetHeader: {
    flex: 1,
    minWidth: 0,
    fontSize: 11,
    fontWeight: '600',
  },
  capsuleHeader: {
    flex: 2.6,
    flexDirection: 'row',
    gap: 2,
  },
  capsuleLabel: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  statusHeader: {
    width: 48,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  setBlock: {
    gap: 4,
  },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 10,
    borderCurve: 'continuous',
    paddingHorizontal: 2,
    paddingVertical: 3,
  },
  targetText: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
  },
  capsule: {
    flex: 2.6,
    flexDirection: 'row',
    alignItems: 'stretch',
    borderRadius: 10,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  capsuleInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    paddingHorizontal: 2,
    fontSize: 14,
    textAlign: 'center',
  },
  capsuleInputWeight: {
    flex: 1.1,
  },
  capsuleDivider: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
  },
  statusColumn: {
    width: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reasonText: {
    fontSize: 12,
    lineHeight: 16,
    paddingLeft: 4,
  },
  notesInput: {
    minHeight: 44,
    borderRadius: 10,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  footerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    paddingHorizontal: 6,
  },
  footerText: {
    fontSize: 13,
    fontWeight: '700',
  },
  footerSpacer: {
    flex: 1,
  },
  coachCueBox: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 3,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 2,
  },
  coachCueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  coachCueLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  coachCueText: {
    fontSize: 13,
    lineHeight: 18,
  },
  substitutesRow: {
    gap: 6,
  },
  substitutesLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  substitutesList: {
    gap: 6,
  },
  substituteChip: {
    minHeight: 38,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  substituteName: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  substituteMeta: {
    fontSize: 12,
  },
})
