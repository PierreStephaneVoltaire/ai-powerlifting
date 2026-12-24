import { callOperation } from '../../utils/operations'
import type { SemanticSliceV1 } from './types'

export type OperationInvoker = (name: string, payload: Record<string, unknown>) => Promise<unknown>

function safeNumber(value: unknown): number | null {
  if (typeof value === 'boolean' || value === null || value === undefined || value === '') return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

function estimateE1rm(kg: number, reps: number, rpe: number | null): number {
  if (kg <= 0 || reps <= 0) return 0
  const rir = rpe !== null ? Math.max(0, 10 - rpe) : 0
  const effectiveReps = reps + rir
  if (effectiveReps <= 1) return Math.round(kg * 100) / 100
  return Math.round(kg * (1 + effectiveReps / 30) * 100) / 100
}

function inferLift(exerciseName: string): string {
  const lower = exerciseName.toLowerCase()
  if (lower.includes('squat')) return 'squat'
  if (lower.includes('bench')) return 'bench'
  if (lower.includes('deadlift')) return 'deadlift'
  return 'accessory'
}

function isoWeekStart(dateStr: string): string {
  const parsed = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return dateStr.slice(0, 10)
  const day = parsed.getUTCDay()
  const offset = day === 0 ? -6 : 1 - day
  parsed.setUTCDate(parsed.getUTCDate() + offset)
  return parsed.toISOString().slice(0, 10)
}

function extractWellnessMean(session: Record<string, unknown>): number | null {
  const direct = safeNumber(session.wellness_mean)
  if (direct !== null) return direct
  const wellness = session.wellness as Record<string, unknown> | undefined
  if (!wellness || typeof wellness !== 'object') return null
  const nums = ['sleep', 'energy', 'soreness', 'mood', 'stress', 'motivation']
    .map(key => safeNumber(wellness[key]))
    .filter((n): n is number => n !== null)
  if (!nums.length) return null
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100
}

function isNonStrengthRecord(record: Record<string, unknown>): boolean {
  const repUnit = typeof record.rep_unit === 'string' ? record.rep_unit.trim() : ''
  if (repUnit !== '' && repUnit !== 'reps') return true
  if (record.duration_minutes != null) return true
  if (record.distance_km != null) return true
  const loadSource = typeof record.load_source === 'string' ? record.load_source : ''
  const loadType = typeof record.load_type === 'string' ? record.load_type : ''
  if (loadSource === 'duration' || loadSource === 'distance') return true
  if (loadType === 'duration' || loadType === 'distance') return true
  return false
}

function isNonStrengthExercise(ex: Record<string, unknown>): boolean {
  if (isNonStrengthRecord(ex)) return true
  const setsData = Array.isArray(ex.sets_data) ? (ex.sets_data as Record<string, unknown>[]) : []
  if (setsData.some(s => s && typeof s === 'object' && s.distance_km != null)) return true
  const setPlan = Array.isArray(ex.set_plan) ? (ex.set_plan as Record<string, unknown>[]) : []
  if (setPlan.some(s => s && typeof s === 'object' && s.distance_km != null)) return true
  return false
}

async function safeInvoke(invoker: OperationInvoker, name: string, payload: Record<string, unknown>): Promise<unknown> {
  try {
    return await invoker(name, payload)
  } catch {
    return null
  }
}

export async function fetchAuthorizedSemanticSlice(
  athletePk: string,
  invoker: OperationInvoker = (name, payload) => callOperation(name, payload),
): Promise<{ slice: SemanticSliceV1; rpe_table: string }> {
  const [rawSessions, rawCompetitions, rawGlossary] = await Promise.all([
    safeInvoke(invoker, 'session_list_full', { pk: athletePk }),
    safeInvoke(invoker, 'health_list_competitions', { op: 'list', pk: athletePk }),
    safeInvoke(invoker, 'exercise_get_glossary', { pk: athletePk }),
  ])

  const rpeTable = 'tuscherer'
  const glossaryList = Array.isArray((rawGlossary as { exercises?: unknown[] } | null)?.exercises)
    ? ((rawGlossary as { exercises: Record<string, unknown>[] }).exercises)
    : []
  const glossaryMap = new Map<string, { axial: number; neural: number; peripheral: number; systemic: number }>()
  const glossaryVersions: SemanticSliceV1['glossary_versions'] = []

  for (const ex of glossaryList) {
    const name = String(ex.name || '').trim()
    if (!name) continue
    const profile = (ex.fatigue_profile || ex.generic_fatigue_profile || {}) as Record<string, unknown>
    const axial = safeNumber(profile.axial) ?? 0.5
    const neural = safeNumber(profile.neural) ?? 0.5
    const peripheral = safeNumber(profile.peripheral) ?? 0.5
    const systemic = safeNumber(profile.systemic) ?? 0.5
    glossaryMap.set(name.toLowerCase(), { axial, neural, peripheral, systemic })
    glossaryVersions.push({
      exercise_name: name,
      effective_from: String(ex.updated_at || '2025-01-01').slice(0, 10),
      effective_to: null,
      axial,
      neural,
      peripheral,
      systemic,
      lift_transfer: (ex.lift_transfer && typeof ex.lift_transfer === 'object')
        ? (ex.lift_transfer as Record<string, unknown>)
        : {},
    })
  }

  const sessionRecords = Array.isArray(rawSessions)
    ? (rawSessions as Record<string, unknown>[])
    : Array.isArray((rawSessions as { sessions?: unknown[] } | null)?.sessions)
      ? ((rawSessions as { sessions: Record<string, unknown>[] }).sessions)
      : []

  const sets: SemanticSliceV1['sets'] = []
  const sessions: SemanticSliceV1['sessions'] = []
  const maxByLift = new Map<string, number>()

  for (const sess of sessionRecords) {
    const sessionDate = String(sess.date || sess.session_date || '').slice(0, 10)
    if (!sessionDate) continue
    const weekIndex = safeNumber(sess.week_number ?? sess.week_index) ?? 1
    const blockId = String(sess.block_id || sess.block_key || 'current')
    const phaseObj = sess.phase as { name?: string } | string | undefined
    const phaseName = typeof phaseObj === 'string'
      ? phaseObj
      : typeof phaseObj?.name === 'string'
        ? phaseObj.name
        : String(sess.phase_name || '')
    sessions.push({
      session_id: String(sess.id || sess.session_id || `${sessionDate}-${weekIndex}`),
      session_date: sessionDate,
      week_index: Math.max(1, Math.round(weekIndex)),
      block_id: blockId,
      phase_name: phaseName,
      session_rpe: safeNumber(sess.session_rpe),
      body_weight_kg: safeNumber(sess.body_weight_kg),
      wellness_mean: extractWellnessMean(sess),
      completed: Boolean(sess.completed),
    })

    const exercises = Array.isArray(sess.exercises) ? (sess.exercises as Record<string, unknown>[]) : []
    for (const ex of exercises) {
      if (isNonStrengthExercise(ex)) continue
      const exerciseName = String(ex.name || ex.exercise_name || '').trim()
      if (!exerciseName) continue
      const lift = String(ex.lift || inferLift(exerciseName))
      const rawSets = Array.isArray(ex.set_rows)
        ? (ex.set_rows as Record<string, unknown>[])
        : Array.isArray(ex.sets_logged)
          ? (ex.sets_logged as Record<string, unknown>[])
          : Array.isArray(ex.sets)
            ? (ex.sets as Record<string, unknown>[])
            : [ex]

      for (const setRow of rawSets) {
        if (setRow !== ex && isNonStrengthRecord(setRow)) continue
        const kg = safeNumber(setRow.kg ?? setRow.weight_kg ?? setRow.load_kg ?? ex.kg) ?? 0
        const reps = Math.max(0, Math.round(safeNumber(setRow.reps ?? ex.reps) ?? 0))
        const rpe = safeNumber(setRow.rpe ?? ex.rpe)
        const status = String(setRow.status || (sess.completed ? 'completed' : 'pending'))
        const e1rm = safeNumber(setRow.e1rm_kg) ?? estimateE1rm(kg, reps, rpe)
        if (kg <= 0 && reps <= 0) continue
        if (status === 'completed' && e1rm > (maxByLift.get(lift) || 0)) {
          maxByLift.set(lift, e1rm)
        }
        sets.push({
          session_date: sessionDate,
          week_index: Math.max(1, Math.round(weekIndex)),
          block_id: blockId,
          lift,
          exercise_name: exerciseName,
          kg,
          reps,
          rpe,
          status,
          e1rm_kg: e1rm,
          rpe_table: rpeTable,
        })
      }
    }
  }

  const weeklyBuckets = new Map<
    string,
    {
      axial: number
      neural: number
      peripheral: number
      systemic: number
      setCount: number
      inol: Record<'squat' | 'bench' | 'deadlift', number>
    }
  >()

  for (const s of sets) {
    if (s.status !== 'completed') continue
    const wk = isoWeekStart(s.session_date)
    const bucket = weeklyBuckets.get(wk) || {
      axial: 0,
      neural: 0,
      peripheral: 0,
      systemic: 0,
      setCount: 0,
      inol: { squat: 0, bench: 0, deadlift: 0 },
    }
    const profile = glossaryMap.get(s.exercise_name.toLowerCase()) || {
      axial: 0.5,
      neural: 0.5,
      peripheral: 0.5,
      systemic: 0.5,
    }
    const intensityScale = s.rpe !== null ? Math.min(Math.max((s.rpe - 4) / 6, 0.3), 1.2) : 0.75
    bucket.axial += profile.axial * intensityScale
    bucket.neural += profile.neural * intensityScale
    bucket.peripheral += profile.peripheral * intensityScale
    bucket.systemic += profile.systemic * intensityScale
    bucket.setCount += 1
    if (s.lift === 'squat' || s.lift === 'bench' || s.lift === 'deadlift') {
      const refMax = maxByLift.get(s.lift) || s.e1rm_kg || s.kg
      if (refMax > 0) {
        const pct = Math.min((s.kg / refMax) * 100, 99)
        const denom = Math.max(100 - pct, 1)
        bucket.inol[s.lift] += s.reps / denom
      }
    }
    weeklyBuckets.set(wk, bucket)
  }

  const orderedWeeks = Array.from(weeklyBuckets.keys()).sort()
  let chronic = 0
  let acute = 0
  const weeklyLoads: SemanticSliceV1['weekly_loads'] = orderedWeeks.map((weekStart) => {
    const b = weeklyBuckets.get(weekStart)!
    const normDiv = Math.max(b.setCount, 12)
    const axial = Math.round(Math.min(b.axial / normDiv, 1.5) * 1000) / 1000
    const neural = Math.round(Math.min(b.neural / normDiv, 1.5) * 1000) / 1000
    const peripheral = Math.round(Math.min(b.peripheral / normDiv, 1.5) * 1000) / 1000
    const systemic = Math.round(Math.min(b.systemic / normDiv, 1.5) * 1000) / 1000
    const fiScore = Math.round(((axial + neural + peripheral + systemic) / 4) * 1000) / 1000
    const weeklyLoad = b.setCount * fiScore * 10
    acute = acute === 0 ? weeklyLoad : acute * 0.5 + weeklyLoad * 0.5
    chronic = chronic === 0 ? weeklyLoad : chronic * 0.75 + weeklyLoad * 0.25
    const tsb = Math.round((chronic - acute) * 100) / 100
    const acwr = chronic > 0.01 ? Math.round((acute / chronic) * 1000) / 1000 : 1
    return {
      week_start: weekStart,
      axial,
      neural,
      peripheral,
      systemic,
      raw_inol_squat: Math.round(b.inol.squat * 1000) / 1000,
      raw_inol_bench: Math.round(b.inol.bench * 1000) / 1000,
      raw_inol_deadlift: Math.round(b.inol.deadlift * 1000) / 1000,
      fi_score: fiScore,
      tsb,
      acwr,
    }
  })

  const compEntries = Array.isArray(rawCompetitions)
    ? (rawCompetitions as Record<string, unknown>[])
    : Array.isArray((rawCompetitions as { competitions?: unknown[]; entries?: unknown[] } | null)?.competitions)
      ? ((rawCompetitions as { competitions: Record<string, unknown>[] }).competitions)
      : Array.isArray((rawCompetitions as { entries?: unknown[] } | null)?.entries)
        ? ((rawCompetitions as { entries: Record<string, unknown>[] }).entries)
        : []

  const competitions: SemanticSliceV1['competitions'] = compEntries
    .map((entry) => {
      const results = (entry.results && typeof entry.results === 'object')
        ? (entry.results as Record<string, unknown>)
        : entry
      const compDate = String(entry.date || entry.comp_date || entry.entry_date || '').slice(0, 10)
      if (!compDate) return null
      return {
        comp_date: compDate,
        squat_kg: safeNumber(results.squat_kg ?? results.squat),
        bench_kg: safeNumber(results.bench_kg ?? results.bench),
        deadlift_kg: safeNumber(results.deadlift_kg ?? results.deadlift),
        total_kg: safeNumber(results.total_kg ?? results.total),
        bw_kg: safeNumber(entry.body_weight_kg ?? entry.bw_kg),
        dots: safeNumber(entry.dots ?? results.dots),
        exclude_from_calibration: Boolean(entry.exclude_from_calibration),
      }
    })
    .filter((item): item is SemanticSliceV1['competitions'][number] => item !== null)

  return {
    rpe_table: rpeTable,
    slice: {
      sets,
      sessions,
      weekly_loads: weeklyLoads,
      competitions,
      glossary_versions: glossaryVersions,
    },
  }
}
