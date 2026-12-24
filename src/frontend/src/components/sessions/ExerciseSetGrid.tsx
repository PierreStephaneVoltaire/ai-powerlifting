import { Box, Text } from '@mantine/core'
import type { ExerciseSetData, RepUnit, SetStatus } from '@powerlifting/types'
import { distanceUnit, fromDisplayDistance, fromDisplayUnit, toDisplayDistance, toDisplayUnit } from '@/utils/units'
import { isNonNegative, isNonNegativeInteger, isValidRpe } from '@/utils/sessionSets'
import DraftNumberInput from './DraftNumberInput'
import SetStatusCheck from './SetStatusCheck'

interface ExerciseSetGridProps {
  sets: ExerciseSetData[]
  statuses: SetStatus[]
  reasonLabels: string[]
  unit: 'kg' | 'lb'
  repUnit?: RepUnit
  repMode?: 'amrap'
  distanceMode?: boolean
  disabled: boolean
  targetLabels: string[]
  lastLabel?: string | null
  onUpdateSet: (setIndex: number, patch: Partial<ExerciseSetData>) => void
  onSelectStatus: (setIndex: number, status: SetStatus) => void
  onEditReasons: (setIndex: number) => void
  testIdPrefix: string
}

function repsHeader(repMode?: 'amrap', repUnit?: RepUnit): string {
  if (repMode === 'amrap') return 'AMRAP'
  if (repUnit === 'minutes') return 'Min'
  if (repUnit === 'seconds') return 'Sec'
  return 'Reps'
}

export default function ExerciseSetGrid({
  sets,
  statuses,
  reasonLabels,
  unit,
  repUnit,
  repMode,
  distanceMode = false,
  disabled,
  targetLabels,
  lastLabel,
  onUpdateSet,
  onSelectStatus,
  onEditReasons,
  testIdPrefix,
}: ExerciseSetGridProps) {
  const repsValid = repUnit === 'minutes' || repUnit === 'seconds' ? isNonNegative : isNonNegativeInteger

  return (
    <Box>
      <div className="if-set-grid-header">
        <span className="if-set-header-num">Set</span>
        <span className="if-set-header-target">Target / Last</span>
        <span className="if-set-grid-labels">
          <span>{distanceMode ? distanceUnit(unit) : unit}</span>
          <span>{repsHeader(repMode, repUnit)}</span>
          <span>RPE</span>
        </span>
        <span className="if-set-header-check" aria-hidden="true" />
      </div>
      {sets.map((set, setIndex) => {
        const target = targetLabels[setIndex] ?? '—'
        return (
          <div className="if-set-grid" key={setIndex} data-testid={`${testIdPrefix}-set-${setIndex + 1}`}>
            <Text className="if-mock-num if-set-num" fz={12} c="var(--text-secondary)">{setIndex + 1}</Text>
            <span className="if-set-target-last" title={`${target}${lastLabel ? ` · ${lastLabel}` : ''}`}>
              {target}
              {lastLabel ? <span className="if-mock-muted">{` · ${lastLabel}`}</span> : null}
            </span>
            <div className="if-set-capsule">
              <DraftNumberInput
                value={distanceMode ? set.distance_km : set.kg}
                onValueChange={(next) => onUpdateSet(setIndex, distanceMode ? { distance_km: next, kg: null } : { kg: next })}
                isValid={isNonNegative}
                toDisplay={distanceMode ? (km) => toDisplayDistance(km, unit) : (kg) => toDisplayUnit(kg, unit)}
                fromDisplay={distanceMode ? (value) => fromDisplayDistance(value, unit) : (value) => fromDisplayUnit(value, unit)}
                disabled={disabled}
                aria-label={`Set ${setIndex + 1} ${distanceMode ? 'distance' : 'weight'}`}
                data-testid={`${testIdPrefix}-${distanceMode ? 'distance' : 'kg'}-${setIndex + 1}`}
              />
              <DraftNumberInput
                value={set.reps}
                onValueChange={(next) => onUpdateSet(setIndex, { reps: next })}
                isValid={repsValid}
                disabled={disabled}
                aria-label={`Set ${setIndex + 1} reps`}
                data-testid={`${testIdPrefix}-reps-${setIndex + 1}`}
              />
              <DraftNumberInput
                value={set.rpe}
                onValueChange={(next) => onUpdateSet(setIndex, { rpe: next })}
                isValid={isValidRpe}
                placeholder="RPE"
                disabled={disabled}
                aria-label={`Set ${setIndex + 1} RPE`}
                data-testid={`${testIdPrefix}-rpe-${setIndex + 1}`}
              />
            </div>
            <span className="if-set-check-cell">
              <SetStatusCheck
                status={statuses[setIndex] ?? 'pending'}
                setNumber={setIndex + 1}
                disabled={disabled}
                reasonLabel={reasonLabels[setIndex]}
                onSelect={(status) => onSelectStatus(setIndex, status)}
                onEditReasons={() => onEditReasons(setIndex)}
                testId={`${testIdPrefix}-check-${setIndex + 1}`}
              />
            </span>
          </div>
        )
      })}
    </Box>
  )
}
