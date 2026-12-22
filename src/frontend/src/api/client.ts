import axios from 'axios'
import api from './http'
import { pollJobResult } from './jobs'
import {
  cachedGet,
  invalidateDomain,
  invalidateDomains,
  patchSessionInCachedProgram,
  addSessionToCachedProgram,
  removeSessionFromCachedProgram,
} from './cache'
import type { SessionPlanPayload } from '../utils/planAlternatives'
import type {
  Program,
  Session,
  PlannedExercise,
  Exercise,
  WeightEntry,
  GlossaryExercise,
  ApiResponse,
  Phase,
  SupplementPhase,
  DietNote,
  BlockNote,
  AthleteGoal,
  FederationLibrary,
  SessionVideo,
  LiftResults,
  VideoLibraryItem,
  VideoSort,
  LiftProfile,
  SessionWellness,
  ImportPending,
  ImportType,
  MergeStrategy,
  AiTemplateEvaluation,
  Template,
  TemplateListEntry,
  TemplateImportJob,
  ConflictResolution,
  PostMeetReport,
  WeekStartDay,
  UserCompetition,
  UserCompetitionUpdate,
  MasterFederation,
  BlockTransitionInput,
  BlockTransitionResult,
  ExerciseHistoryEntry,
  ExercisePRRecord,
} from '@powerlifting/types'





function templatePath(sk: string, suffix = ''): string {
  return `/templates/${encodeURIComponent(sk)}${suffix}`
}

interface SessionTarget {
  session_id?: string
}

interface SessionMutationResult {
  session?: Session
  deleted?: string
  success?: boolean
}

async function cacheSessionMutation(
  date: string,
  index: number,
  result: SessionMutationResult,
  fallback?: Session,
): Promise<Session | undefined> {
  const session = result.session || fallback
  if (session) await patchSessionInCachedProgram(`/programs/current`, date, index, () => session, session.id)
  return session
}

export function sessionTarget(session_id?: string): SessionTarget {
  return session_id ? { session_id } : {}
}

export function isApiNotFound(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 404
}

// ─── Setup ──────────────────────────────────────────────────────────────────

export interface SetupStatus {
  mapped_pk: string
  authenticated: boolean
  readOnly: boolean
  hasCurrentProgram: boolean
  needsSetup: boolean
}

export interface InitializeSetupInput {
  mode: 'blank' | 'manual_sessions' | 'template'
  programName?: string
  startDate: string
  weekStartDay: WeekStartDay
  templateSk?: string
  maxes?: Record<string, number>
}

export interface InitializeSetupResult {
  status: 'initialized' | 'gate_blocked'
  mode?: InitializeSetupInput['mode']
  programSk?: string
  sessionCount?: number
  missingMaxes?: string[]
  templateSk?: string
  startDate?: string
  weekStartDay?: WeekStartDay
}

export async function fetchSetupStatus(): Promise<SetupStatus> {
  const res = await api.get<ApiResponse<SetupStatus>>('/setup/status')
  return res.data.data
}

export async function initializeSetup(input: InitializeSetupInput): Promise<InitializeSetupResult> {
  const res = await api.post<ApiResponse<InitializeSetupResult>>('/setup/initialize', { ...input, ...input })
  return res.data.data
}

// ─── Programs ────────────────────────────────────────────────────────────────

export async function transitionBlock(input: BlockTransitionInput): Promise<BlockTransitionResult> {
  const response = await api.post<ApiResponse<BlockTransitionResult>>('/programs/current/blocks/transition', input)
  await invalidateDomains(['programs', 'program:current', 'sessions:current', 'analytics'])
  return response.data.data
}

export async function fetchProgram(): Promise<Program> {
  const data = await cachedGet(api, `/programs/current`, [`program:current`, `sessions:current`])
  return data.data
}

export async function updateMetaField(
  field: string,
  value: unknown
): Promise<Record<string, unknown>> {
  const res = await api.put<ApiResponse<Record<string, unknown>>>(`/programs/current/meta`, { field, value })
  await invalidateDomain(`program:current`)
  return res.data.data
}

export async function updateMetaFields(updates: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await api.put<ApiResponse<Record<string, unknown>>>(`/programs/current/meta`, { updates })
  await invalidateDomain(`program:current`)
  return res.data.data
}

// ─── Sessions ────────────────────────────────────────────────────────────────

export async function createSession(
  session: Partial<Session> & { date: string },
  envelope?: SessionTarget,
): Promise<Session> {
  const res = await api.post<ApiResponse<{ success: boolean; session: Session }>>(
    `/sessions/current`,
    { ...session, ...envelope }
  )
  const created = res.data.data.session
  await addSessionToCachedProgram(`/programs/current`, created)
  return created
}

export async function deleteSession(
  date: string,
  index: number,
  envelope?: SessionTarget,
): Promise<SessionMutationResult> {
  const res = await api.delete<ApiResponse<SessionMutationResult>>(`/sessions/current/${date}/${index}`, { data: envelope })
  await removeSessionFromCachedProgram(`/programs/current`, date, index, envelope?.session_id)
  return res.data.data
}

export async function updateSession(
  date: string,
  index: number,
  session: Session,
  envelope?: SessionTarget,
): Promise<Session> {
  const res = await api.put<ApiResponse<{ success: boolean; session: Session }>>(`/sessions/current/${date}/${index}`, { ...session, ...envelope })
  const result = res.data.data
  const updated = result.session || session
  await cacheSessionMutation(date, index, result, updated)
  return updated
}

export async function updatePlannedExercises(
  date: string,
  index: number,
  plannedExercises: PlannedExercise[],
  envelope?: SessionTarget,
): Promise<void> {
  await api.put(`/programs/current/designer/${date}/${index}/planned-exercises`, { planned_exercises: plannedExercises, ...envelope })
  await patchSessionInCachedProgram(`/programs/current`, date, index,
    (s) => ({ ...s, planned_exercises: plannedExercises }))
}

export async function updateSessionPlan(
  date: string,
  index: number,
  payload: SessionPlanPayload,
): Promise<void> {
  const body: SessionPlanPayload = {
    planned_exercises: payload.planned_exercises,
    ...(payload.coach_notes !== undefined ? { coach_notes: payload.coach_notes } : {}),
    ...(payload.alternatives !== undefined ? { alternatives: payload.alternatives } : {}),
    ...(payload.session_id ? { session_id: payload.session_id } : {}),
  }
  await api.put(`/programs/current/designer/${date}/${index}/session-plan`, body)
  await patchSessionInCachedProgram(
    `/programs/current`,
    date,
    index,
    (s) => ({
      ...s,
      planned_exercises: body.planned_exercises,
      ...(body.coach_notes !== undefined ? { coach_notes: body.coach_notes } : {}),
      ...(body.alternatives !== undefined ? { alternatives: body.alternatives } : {}),
    }),
    body.session_id,
  )
}

export async function rescheduleSession(
  date: string,
  index: number,
  newDate: string,
  newDay: string,
  envelope?: SessionTarget,
): Promise<Session> {
  const res = await api.patch<ApiResponse<{ success: boolean; session: Session }>>(`/sessions/current/${date}/${index}/reschedule`, {
    newDate,
    newDay,
    ...envelope,
  })
  const result = res.data.data
  const updated = result.session || { date: newDate, day: newDay } as Session
  await cacheSessionMutation(date, index, result, updated)
  return updated
}

export async function completeSession(
  date: string,
  index: number,
  data: { rpe?: number; bodyWeightKg?: number; notes?: string; wellness?: SessionWellness | null },
  envelope?: SessionTarget,
): Promise<Session> {
  const res = await api.patch<ApiResponse<{ success: boolean; session: Session }>>(`/sessions/current/${date}/${index}/complete`, { ...data, ...envelope })
  const result = res.data.data
  const updated = result.session
  if (!updated) throw new Error('Session completion response did not include the updated session')
  await cacheSessionMutation(date, index, result, updated)
  return updated
}

export async function draftSessionNotes(
  date: string,
  index: number,
  data: { session: Session; answers: Record<string, unknown> }
): Promise<{ notes: string }> {
  const res = await api.post<ApiResponse<{ notes: string }>>(
    `/sessions/current/${date}/${index}/notes/draft`,
    data
  )
  return res.data.data
}

export interface AutoRegulationResponse {
  status: 'needs_more_info' | 'denied' | 'ready'
  message: string
  follow_up_questions: string[]
  proposed_exercises: Exercise[] | null
  diff: string[]
  reasoning: string
  reasoning_note: string
}

export async function requestAutoRegulation(
  date: string,
  index: number,
  data: {
    session: Session
    exerciseIndex: number
    mode: 'change_exercise' | 'change_weight'
    toggles: Record<string, boolean>
    userMessage: string
    conversation: Array<{ role: 'user' | 'assistant'; content: string }>
  }
): Promise<AutoRegulationResponse> {
  const res = await api.post<ApiResponse<AutoRegulationResponse>>(
    `/sessions/current/${date}/${index}/autoregulation`,
    data
  )
  return res.data.data
}

export async function fetchExerciseHistory(
  exerciseName: string,
  excludeSessionId?: string,
): Promise<ExerciseHistoryEntry[]> {
  const res = await api.get<ApiResponse<{ entries: ExerciseHistoryEntry[] }>>(
    '/sessions/current/exercise-history',
    { params: { exercise: exerciseName, ...(excludeSessionId ? { excludeSessionId } : {}) } }
  )
  return res.data.data.entries
}

export async function fetchExercisePRs(
  exerciseName: string,
): Promise<ExercisePRRecord[]> {
  const res = await api.get<ApiResponse<{ records: ExercisePRRecord[] }>>(
    '/sessions/current/exercise-prs',
    { params: { exercise: exerciseName } }
  )
  return res.data.data.records
}

// ─── Maxes ───────────────────────────────────────────────────────────────────

export async function updateTargetMaxes(
  maxes: { squat_kg: number; bench_kg: number; deadlift_kg: number }
): Promise<Record<string, unknown>> {
  const res = await api.put<ApiResponse<Record<string, unknown>>>(`/maxes/current`, { ...maxes })
  await invalidateDomains([`maxes:current`, `program:current`])
  return res.data.data
}

export async function updateBodyWeight(
  weightKg: number
): Promise<Record<string, unknown>> {
  const res = await api.put<ApiResponse<Record<string, unknown>>>(`/programs/current/body-weight`, { weightKg })
  await invalidateDomains([`program:current`, `weight-log:current`])
  return res.data.data
}

export async function updatePhases(
  phases: Phase[],
  block: string | undefined
): Promise<Record<string, unknown>> {
  const body: { phases: Phase[]; block?: string } = { phases }
  if (block !== undefined) body.block = block
  const res = await api.put<ApiResponse<Record<string, unknown>>>(`/programs/current/phases`, body)
  await invalidateDomain(`program:current`)
  return res.data.data
}

// ─── Weight Log ──────────────────────────────────────────────────────────────

export async function fetchWeightLog(): Promise<WeightEntry[]> {
  const data = await cachedGet(api, `/weight/current`, [`weight-log:current`])
  return data.data.entries
}

export async function addWeightEntry(
  entry: WeightEntry
): Promise<void> {
  await api.post(`/weight/current`, entry)
  await invalidateDomain(`weight-log:current`)
}

export async function removeWeightEntry(
  date: string
): Promise<void> {
  await api.delete(`/weight/current/${date}`)
  await invalidateDomain(`weight-log:current`)
}

// ─── Exercises (Glossary) ────────────────────────────────────────────────────

export async function fetchGlossary(): Promise<GlossaryExercise[]> {
  const data = await cachedGet(api, '/exercises', ['glossary'])
  return data.data
}

export async function searchExercises(query: string): Promise<GlossaryExercise[]> {
  const res = await api.get<ApiResponse<GlossaryExercise[]>>(
    `/exercises/search?q=${encodeURIComponent(query)}`
  )
  return res.data.data
}

export async function upsertExercise(
  exercise: GlossaryExercise
): Promise<void> {
  if (exercise.id) {
    await api.put(`/exercises/${exercise.id}`, exercise)
  } else {
    await api.post('/exercises', exercise)
  }
  await invalidateDomain('glossary')
}

export async function deleteExercise(exerciseId: string): Promise<void> {
  await api.delete(`/exercises/${exerciseId}`)
  await invalidateDomain('glossary')
}

// ─── Supplements ──────────────────────────────────────────────────────────────

export async function updateSupplementPhases(
  phases: SupplementPhase[]
): Promise<Record<string, unknown>> {
  const res = await api.put<ApiResponse<Record<string, unknown>>>(`/supplements/current`, { phases })
  await invalidateDomain(`supplements:current`)
  return res.data.data
}

// ─── Diet Notes ───────────────────────────────────────────────────────────────

export async function updateDietNotes(
  dietNotes: DietNote[]
): Promise<Record<string, unknown>> {
  const res = await api.put<ApiResponse<Record<string, unknown>>>(`/diet-notes/current`, { dietNotes })
  await invalidateDomain(`diet-notes:current`)
  return res.data.data
}

// ─── Block Notes ───────────────────────────────────────────────────────────────

export async function updateBlockNotes(
  blockNotes: BlockNote[]
): Promise<Record<string, unknown>> {
  const res = await api.put<ApiResponse<Record<string, unknown>>>(`/block-notes/current`, { blockNotes })
  await invalidateDomain(`block-notes:current`)
  return res.data.data
}

// ─── Goals ───────────────────────────────────────────────────────────────────

export async function fetchGoals(): Promise<AthleteGoal[]> {
  const data = await cachedGet(api, '/goals', ['goals'])
  return data.data
}

export async function updateGoals(goals: AthleteGoal[]): Promise<void> {
  await api.put(`/goals`, { goals })
  await invalidateDomains(['goals', 'program:current'])
}

// ─── Federations ─────────────────────────────────────────────────────────────

export async function fetchFederationLibrary(): Promise<FederationLibrary> {
  const data = await cachedGet(api, '/federations?format=library', ['federations'])
  return data.data
}

export async function updateFederationLibrary(
  library: FederationLibrary,
): Promise<FederationLibrary> {
  const res = await api.put<ApiResponse<FederationLibrary>>('/federations', { library })
  await invalidateDomain('federations')
  return res.data.data
}

// ─── Competitions ─────────────────────────────────────────────────────────────

export async function fetchUserCompetitions(filters?: { country?: string; state?: string }): Promise<UserCompetition[]> {
  const params = new URLSearchParams()
  if (filters?.country) params.set('country', filters.country)
  if (filters?.state) params.set('state', filters.state)
  const qs = params.toString()
  const data = await cachedGet(api, `/competitions${qs ? `?${qs}` : ''}`, ['competitions', 'program:current'])
  return data.data
}

export async function patchUserCompetition(
  masterId: string,
  updates: UserCompetitionUpdate
): Promise<UserCompetition> {
  const res = await api.patch<ApiResponse<UserCompetition>>(`/competitions/${masterId}`, { ...updates })
  await invalidateDomains(['competitions', 'program:current'])
  return res.data.data
}

export async function completeUserCompetition(
  masterId: string,
  results: LiftResults,
  bodyWeightKg: number,
  postMeetReport?: PostMeetReport,
): Promise<UserCompetition> {
  const res = await api.post<ApiResponse<UserCompetition>>(`/competitions/${masterId}/complete`, { results, bodyWeightKg, postMeetReport })
  await invalidateDomains(['competitions', 'program:current'])
  return res.data.data
}

export async function fetchFederations(filters?: { country?: string }): Promise<MasterFederation[]> {
  const params = new URLSearchParams()
  if (filters?.country) params.set('country', filters.country)
  const qs = params.toString()
  const data = await cachedGet(api, `/federations${qs ? `?${qs}` : ''}`, ['federations:master'])
  return data.data
}

export type FederationUpdatePayload = {
  name?: string
  abbreviation?: string | null
  region?: string | null
  website_url?: string | null
  status?: 'active' | 'archived'
  has_standards?: boolean
  standard_unit?: 'kg' | 'dots' | null
  standards?: Record<string, import('@powerlifting/types').FederationStandard>
  display_options?: import('@powerlifting/types').FederationDisplayOptions | null
}

export async function updateFederation(
  masterId: string,
  updates: FederationUpdatePayload,
): Promise<void> {
  await api.put(`/federations/${masterId}`, updates)
  await invalidateDomain('federations:master')
}

// ─── Videos ───────────────────────────────────────────────────────────────────

export async function getVideos(
  exercise?: string,
  sort: VideoSort = 'newest'
): Promise<{ videos: VideoLibraryItem[]; exercises: string[] }> {
  const params = new URLSearchParams()
  if (exercise) params.set('exercise', exercise)
  params.set('sort', sort)
  const res = await api.get<ApiResponse<{ videos: VideoLibraryItem[]; exercises: string[] }>>(
    `/videos?${params}`
  )
  return res.data.data
}


export async function updateSessionVideo(
  sessionDate: string,
  videoId: string,
  updates: { exerciseName?: string; setNumber?: number; notes?: string },
  sessionId?: string,
): Promise<SessionVideo> {
  const res = await api.patch<ApiResponse<SessionVideo>>(
    `/videos/current/${sessionDate}/${videoId}`,
    { ...updates, sessionId }
  )
  return res.data.data
}

export async function removeSessionVideo(
  sessionDate: string,
  videoId: string,
  sessionId?: string,
): Promise<void> {
  await api.delete(`/videos/current/${sessionDate}/${videoId}`, { data: { sessionId } })
}

// ─── Lift Profiles ────────────────────────────────────────────────────────────

type LiftProfileStimulusEstimate = Pick<LiftProfile, 'lift'> & {
  stimulus_coefficient: number
  stimulus_coefficient_confidence: 'low' | 'medium' | 'high'
  stimulus_coefficient_reasoning: string
  stimulus_coefficient_updated_at: string
}

interface LiftProfileSuggestion {
  lift: LiftProfile['lift']
  options: Record<string, string>
  volume_tolerance: LiftProfile['volume_tolerance'] | null
  changed: string[]
}

export async function updateLiftProfiles(
  liftProfiles: LiftProfile[]
): Promise<Record<string, unknown>> {
  const res = await api.put<ApiResponse<Record<string, unknown>>>(`/programs/current/lift-profiles`, { liftProfiles })
  await invalidateDomain(`program:current`)
  return res.data.data
}

export async function suggestLiftProfile(lift: LiftProfile['lift'], description: string, profile: LiftProfile): Promise<LiftProfileSuggestion> {
  const res = await api.post<ApiResponse<LiftProfileSuggestion>>('/analytics/lift-profile/suggest', { lift, description, profile })
  if (res.data.error) throw new Error(String(res.data.error))
  return res.data.data
}

export async function estimateLiftProfileStimulus(
  profile: LiftProfile
): Promise<LiftProfileStimulusEstimate> {
  const res = await api.post<ApiResponse<LiftProfileStimulusEstimate>>(
    '/analytics/lift-profile/estimate-stimulus',
    { profile }
  )
  if (res.data.error) throw new Error(String(res.data.error))
  return res.data.data
}

export async function fetchE1rmMultiplierSuggestions(): Promise<Record<string, {
  lift: string
  suggested_multiplier: number
  current_multiplier: number
  difference: number
  basis: string
  sample_size: number
} | null>> {
  const res = await api.post<ApiResponse<any>>('/analytics/e1rm-multiplier/suggestions')
  return res.data.data
}

// ─── Import ──────────────────────────────────────────────────────────────────

export async function uploadImport(file: File, importType: ImportType, instructions: string): Promise<{
  import_id: string;
  classification: ImportType;
  warnings: any[];
  parse_notes: string;
}> {
  const formData = new FormData()
  formData.append('import_type', importType)
  formData.append('import_instructions', instructions)
  formData.append('file', file)
  const res = await api.post('/import/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  })
  return res.data
}

export async function fetchPendingImport(importId: string): Promise<ImportPending> {
  const res = await api.get(`/import/${importId}`)
  return res.data
}

export async function applyImport(importId: string, body: {
  merge_strategy: MergeStrategy;
  conflict_resolutions?: ConflictResolution[];
  start_date?: string;
  classification_override?: ImportType;
  glossary_overrides?: Record<string, string>;
  confirmed_auto_adds?: Array<Partial<GlossaryExercise>>;
}): Promise<any> {
  const res = await api.post(`/import/${importId}/apply`, body)
  return res.data
}

// ─── Templates ────────────────────────────────────────────────────────────────

export async function fetchTemplates(includeArchived: boolean = false): Promise<TemplateListEntry[]> {
  const res = await api.get('/templates', { params: { includeArchived } })
  return res.data
}

export async function fetchTemplate(sk: string): Promise<Template> {
  const res = await api.get(templatePath(sk))
  return { ...res.data, sk: res.data?.sk ?? sk }
}

export async function deleteTemplate(sk: string): Promise<{ status: 'deleted'; sk: string }> {
  const res = await api.delete(templatePath(sk))
  return res.data
}

export async function evaluateTemplate(sk: string, context: string, signal?: AbortSignal): Promise<AiTemplateEvaluation> {
  const res = await api.post<AiTemplateEvaluation | { job_id: string; status: string }>(templatePath(sk, '/evaluate'), { context }, { signal })
  const data = res.data
  if (data && typeof data === 'object' && 'job_id' in data && typeof data.job_id === 'string') {
    return pollJobResult<AiTemplateEvaluation>(data.job_id, { signal })
  }
  return data as AiTemplateEvaluation
}

export async function applyTemplate(sk: string, body: {
  target: string;
  start_date?: string;
  week_start_day: WeekStartDay;
}): Promise<any> {
  const res = await api.post(templatePath(sk, '/apply'), body)
  return res.data
}

export async function confirmApplyTemplate(sk: string, body: {
  backfilled_maxes?: Record<string, number>;
  start_date?: string;
  week_start_day: WeekStartDay;
  target?: string;
  block_id?: string;
  block_name?: string;
  operation_id?: string;
}): Promise<{ program_sk: string }> {
  const res = await api.post(templatePath(sk, '/apply/confirm'), body)
  return res.data
}

export async function createBlankTemplate(body: {
  name: string
  description?: string
  program_context?: string
  estimated_weeks?: number
  days_per_week?: number
}): Promise<{ sk: string }> {
  const res = await api.post('/templates/blank', { ...body })
  return res.data
}

export async function updateTemplate(sk: string, template: Template): Promise<Record<string, unknown>> {
  const res = await api.put<Record<string, unknown>>(templatePath(sk), { ...template })
  return res.data
}

export async function publishTemplate(sk: string): Promise<Record<string, unknown>> {
  const res = await api.post<Record<string, unknown>>(templatePath(sk, '/publish'))
  return res.data
}

export async function unpublishTemplate(sk: string): Promise<Record<string, unknown>> {
  const res = await api.post<Record<string, unknown>>(templatePath(sk, '/unpublish'))
  return res.data
}

export async function uploadTemplateImport(file: File, instructions: string): Promise<{ job_id: string; status: TemplateImportJob['status'] }> {
  const formData = new FormData()
  formData.append('instructions', instructions)
  formData.append('file', file)
  const res = await api.post('/templates/imports', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  })
  return res.data
}

export async function fetchTemplateImport(jobId: string): Promise<TemplateImportJob> {
  const res = await api.get(`/templates/imports/${encodeURIComponent(jobId)}`)
  const job: TemplateImportJob = res.data
  if (job.template_sk) await invalidateDomain('templates')
  return job
}

// ─── Archive & e1RM ─────────────────────────────────────────────────────────

export async function archiveExercise(id: string): Promise<void> {
  await api.patch(`/exercises/${id}/archive`)
}

export async function unarchiveExercise(id: string): Promise<void> {
  await api.patch(`/exercises/${id}/unarchive`)
}

export type EstimateAspect = 'fatigue' | 'e1rm' | 'muscles' | 'lift_transfer' | 'text'

export interface EstimateResult {
  saved: string[]
  failed: { id: string; reason: string }[]
}

export const ESTIMATE_BATCH_SIZE = 25

export async function estimateExercises(ids: string[], aspects: EstimateAspect[]): Promise<EstimateResult> {
  const result: EstimateResult = { saved: [], failed: [] }
  for (let start = 0; start < ids.length; start += ESTIMATE_BATCH_SIZE) {
    const chunk = ids.slice(start, start + ESTIMATE_BATCH_SIZE)
    try {
      const res = await api.post<ApiResponse<EstimateResult>>('/exercises/estimate', { ids: chunk, aspects })
      result.saved.push(...res.data.data.saved)
      result.failed.push(...res.data.data.failed)
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Request failed'
      result.failed.push(...chunk.map((id) => ({ id, reason })))
    }
  }
  if (result.saved.length > 0) await invalidateDomain('glossary')
  return result
}

// ─── Stats ───────────────────────────────────────────────────────────────────

export async function fetchStatCategories(): Promise<any> {
  // The backend returns 503 while the OpenPowerlifting dataset is still
  // loading, with a JSON body { error: 'DATASET_NOT_FOUND', message: ... }.
  // Axios throws on non-2xx, so we catch and return the structured body so
  // callers can distinguish "dataset loading" from a real transport failure.
  try {
    const res = await api.get('/stats/categories')
    return res.data
  } catch (err: any) {
    const status = err?.response?.status
    const body = err?.response?.data
    if (status === 503 && body) {
      return { ...body, _status: 503 }
    }
    if (status === 404 && body) {
      return { ...body, _status: 404 }
    }
    throw err
  }
}

export async function analyzeStats(payload: any): Promise<any> {
  const res = await api.post('/stats/analyze', payload)
  return res.data
}

export interface RankingPercentileCard {
  squat: number | null
  bench: number | null
  deadlift: number | null
  total: number | null
  top10_mean_squat: number | null
  top10_mean_bench: number | null
  top10_mean_deadlift: number | null
  top10_mean_total: number | null
}

export interface RankingPercentileResult {
  global: RankingPercentileCard
  national: RankingPercentileCard | null
  regional: RankingPercentileCard | null
  weight_class_label: string | null
  meta: {
    global_n: number
    national_n: number | null
    regional_n: number | null
  }
}

interface RankingPercentileParams {
  squat_kg?: number
  bench_kg?: number
  deadlift_kg?: number
  bodyweight_kg?: number
  sex_code?: string
  country?: string
  region?: string
  age_class?: string
  equipment?: string
}

export async function fetchRankingPercentile(params: RankingPercentileParams): Promise<RankingPercentileResult> {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key, String(value))
    }
  }
  const url = `/stats/ranking_percentile?${query.toString()}`
  const data = await cachedGet(api, url, ['stats:percentile'])
  return data
}


export default api
