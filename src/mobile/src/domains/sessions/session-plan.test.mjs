import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import {
  canonicalSnapshot,
  createOfflineEngine,
  draftBindingFromDraft,
  draftRowId,
  fallbackSessionDraftBinding,
  isSameSessionMutation,
  partitionKey,
  sessionDraftKey,
} from './offline-engine.ts'
import { isQueueableMutation, mutationFingerprint } from './offline-rules.ts'
import {
  applyPlanSwapToEditorState,
  buildDaySwapPlan,
  buildExerciseSwapPlan,
  executePlanSwapTransaction,
  extractSessionMutationDate,
  formatPlannedPrescription,
  hasLoggedExerciseWork,
  initialActiveDayMeta,
  matchPlannedExercises,
  plannedExerciseToLoggedExercise,
  sanitizeSessionPlanPatch,
  sessionPlanEndpointPath,
} from './session-plan.ts'

function createFixtureSession() {
  return {
    id: 'plan-swap',
    date: '2026-12-21',
    day: 'Monday',
    week: 'W1',
    week_number: 1,
    phase: { name: 'Strength', intent: 'Heavy triples', start_week: 1, end_week: 4 },
    status: 'logged',
    completed: false,
    session_notes: 'Left knee felt good',
    session_rpe: null,
    body_weight_kg: 82.5,
    coach_notes: 'Keep the main lifts crisp',
    exercises: [
      {
        id: 'logged-squat',
        name: 'Squat',
        glossary_id: 'squat',
        sets: 1,
        reps: 3,
        kg: 100,
        notes: 'Warmup felt snappy',
        set_ids: ['logged-squat-1'],
        set_statuses: ['completed'],
        failed_set_reasons: [[]],
        sets_data: [{ reps: 3, kg: 100, rpe: 6.5 }],
      },
    ],
    planned_exercises: [
      {
        id: 'squat',
        name: 'Squat',
        glossary_id: 'squat',
        sets: 3,
        reps: 4,
        kg: 140,
        rpe_target: 8,
        coach_notes: 'Brace before descent',
        notes: 'Belt on top sets',
        alternatives: [
          {
            id: 'pause-squat',
            name: 'Pause squat',
            glossary_id: 'pause-squat',
            sets: 2,
            reps: 3,
            kg: 115,
            rpe_target: 7.5,
            coach_notes: 'Pause for two counts',
            notes: 'No bounce',
          },
        ],
      },
      {
        id: 'bench',
        name: 'Bench press',
        glossary_id: 'bench',
        sets: 4,
        reps: 5,
        kg: 75,
        rpe_target: 8,
        coach_notes: 'Hold the touch',
      },
    ],
    alternatives: [
      {
        id: 'travel',
        label: 'Travel day',
        coach_notes: 'No rack needed',
        planned_exercises: [
          {
            id: 'db-row',
            name: 'Dumbbell row',
            sets: 3,
            reps: 10,
            kg: 25,
            rpe_target: 8,
            coach_notes: 'Control the lowering',
            alternatives: [
              {
                id: 'band-row',
                name: 'Band row',
                sets: 2,
                reps: 15,
                kg: null,
                rpe_target: 7,
                coach_notes: 'Keep tension',
              },
            ],
          },
        ],
      },
    ],
  }
}

test('exercise swap retains previous option for swap-back and omits logged exercises and session_notes', () => {
  const session = createFixtureSession()
  const swapped = buildExerciseSwapPlan(session, 0, 0)
  assert.ok(swapped)

  assert.equal('exercises' in swapped.patch, false)
  assert.equal('session_notes' in swapped.patch, false)
  assert.equal('coach_notes' in swapped.patch, false)
  assert.equal('alternatives' in swapped.patch, false)
  assert.equal(swapped.patch.session_id, 'plan-swap')
  assert.equal(swapped.patch.planned_exercises[0].name, 'Pause squat')
  assert.equal(swapped.patch.planned_exercises[0].kg, 115)
  assert.equal(swapped.patch.planned_exercises[0].coach_notes, 'Pause for two counts')
  assert.equal(swapped.patch.planned_exercises[0].alternatives?.length, 1)
  assert.equal(swapped.patch.planned_exercises[0].alternatives?.[0].name, 'Squat')
  assert.equal(swapped.patch.planned_exercises[0].alternatives?.[0].kg, 140)
  assert.equal(swapped.patch.planned_exercises[0].alternatives?.[0].coach_notes, 'Brace before descent')
  assert.equal(swapped.patch.planned_exercises[1].name, 'Bench press')

  assert.deepEqual(swapped.nextSession.exercises, session.exercises)
  assert.equal(swapped.nextSession.session_notes, 'Left knee felt good')

  const swappedBack = buildExerciseSwapPlan(swapped.nextSession, 0, 0)
  assert.ok(swappedBack)
  assert.equal(swappedBack.patch.planned_exercises[0].name, 'Squat')
  assert.equal(swappedBack.patch.planned_exercises[0].kg, 140)
  assert.equal(swappedBack.patch.planned_exercises[0].alternatives?.[0].name, 'Pause squat')
  assert.deepEqual(swappedBack.nextSession.exercises, session.exercises)
  assert.equal(swappedBack.nextSession.session_notes, 'Left knee felt good')
})

test('day swap retains previous workout including prior exercise swap, swaps back, and preserves logged sets', () => {
  const session = createFixtureSession()
  const afterExerciseSwap = buildExerciseSwapPlan(session, 0, 0)
  assert.ok(afterExerciseSwap)

  const initialMeta = initialActiveDayMeta(afterExerciseSwap.nextSession, 'Primary workout')
  assert.deepEqual(initialMeta, { id: 'primary', label: 'Primary workout' })

  const daySwapped = buildDaySwapPlan(afterExerciseSwap.nextSession, 0, initialMeta)
  assert.ok(daySwapped)
  assert.equal('exercises' in daySwapped.patch, false)
  assert.equal('session_notes' in daySwapped.patch, false)
  assert.equal(daySwapped.patch.session_id, 'plan-swap')
  assert.equal(daySwapped.patch.coach_notes, 'No rack needed')
  assert.equal(daySwapped.patch.planned_exercises[0].name, 'Dumbbell row')
  assert.equal(daySwapped.patch.alternatives?.length, 1)
  assert.equal(daySwapped.patch.alternatives?.[0].id, 'primary')
  assert.equal(daySwapped.patch.alternatives?.[0].label, 'Primary workout')
  assert.equal(daySwapped.patch.alternatives?.[0].coach_notes, 'Keep the main lifts crisp')
  assert.equal(daySwapped.patch.alternatives?.[0].planned_exercises[0].name, 'Pause squat')
  assert.deepEqual(daySwapped.nextActiveDayMeta, { id: 'travel', label: 'Travel day' })
  assert.deepEqual(daySwapped.nextSession.exercises, session.exercises)
  assert.equal(daySwapped.nextSession.session_notes, 'Left knee felt good')

  const reloadedMeta = initialActiveDayMeta(daySwapped.nextSession, 'Primary workout')
  assert.deepEqual(reloadedMeta, { id: 'current', label: 'Current workout' })

  const daySwappedBack = buildDaySwapPlan(daySwapped.nextSession, 0, daySwapped.nextActiveDayMeta)
  assert.ok(daySwappedBack)
  assert.equal(daySwappedBack.patch.coach_notes, 'Keep the main lifts crisp')
  assert.equal(daySwappedBack.patch.planned_exercises[0].name, 'Pause squat')
  assert.equal(daySwappedBack.patch.alternatives?.[0].id, 'travel')
  assert.equal(daySwappedBack.patch.alternatives?.[0].label, 'Travel day')
  assert.deepEqual(daySwappedBack.nextSession.exercises, session.exercises)
  assert.equal(daySwappedBack.nextSession.session_notes, 'Left knee felt good')
})

test('plan matching, prescription formatting, and logged-work detection keep coach cues distinct', () => {
  const session = createFixtureSession()
  const matched = matchPlannedExercises(session.exercises, session.planned_exercises)
  assert.deepEqual(matched.matchedPlannedByExerciseIndex, [0])
  assert.deepEqual(matched.unmatchedPlannedIndices, [1])
  assert.equal(hasLoggedExerciseWork(session, true), true)

  const loggedFromPlan = plannedExerciseToLoggedExercise(session.planned_exercises[0], 'new-ex')
  assert.equal(loggedFromPlan.notes, 'Belt on top sets')
  assert.equal(loggedFromPlan.sets, 3)
  assert.equal(loggedFromPlan.kg, 140)
  assert.equal(formatPlannedPrescription(session.planned_exercises[0], 'kg'), '3 × 4 · 140 kg · RPE 8')
})

test('session-plan endpoint path, sanitization, offline queueing, and HTTP round-trip preserve logged sets', async () => {
  const path = sessionPlanEndpointPath('2026-12-21', 1)
  assert.equal(path, '/programs/current/designer/2026-12-21/1/session-plan')
  assert.equal(extractSessionMutationDate(path), '2026-12-21')

  const session = createFixtureSession()
  const swapped = buildExerciseSwapPlan(session, 0, 0)
  assert.ok(swapped)
  const polluted = {
    ...swapped.patch,
    exercises: session.exercises,
    session_notes: 'Should be stripped',
  }
  const sanitized = sanitizeSessionPlanPatch(polluted)
  assert.equal('exercises' in sanitized, false)
  assert.equal('session_notes' in sanitized, false)

  assert.equal(isQueueableMutation('PUT', path, sanitized), true)
  const withoutId = { ...sanitized }
  delete withoutId.session_id
  assert.equal(isQueueableMutation('PUT', path, withoutId), false)
  assert.equal(
    mutationFingerprint('PUT', path, sanitized),
    mutationFingerprint('put', path, {
      session_id: sanitized.session_id,
      planned_exercises: sanitized.planned_exercises,
    }),
  )

  let stored = createFixtureSession()
  const requests = []
  const server = createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      const url = req.url ?? ''
      if (req.method === 'GET' && url === '/api/programs/current') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ data: { sessions: [stored] }, error: null }))
        return
      }
      if (req.method === 'PUT' && url === `/api${sessionPlanEndpointPath(stored.date, 0)}`) {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        requests.push({ url, method: req.method, body })
        assert.equal('exercises' in body, false)
        assert.equal('session_notes' in body, false)
        stored = {
          ...stored,
          planned_exercises: body.planned_exercises,
          ...(body.coach_notes !== undefined ? { coach_notes: body.coach_notes } : {}),
          ...(body.alternatives !== undefined ? { alternatives: body.alternatives } : {}),
        }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ data: { success: true }, error: null }))
        return
      }
      res.writeHead(404)
      res.end()
    })
  })
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    const base = `http://127.0.0.1:${port}/api`

    const exSwap = buildExerciseSwapPlan(stored, 0, 0)
    const res1 = await fetch(`${base}${sessionPlanEndpointPath(stored.date, 0)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sanitizeSessionPlanPatch(exSwap.patch)),
    })
    assert.equal(res1.status, 200)

    const reload1 = await (await fetch(`${base}/programs/current`)).json()
    assert.equal(reload1.data.sessions[0].planned_exercises[0].name, 'Pause squat')
    assert.equal(reload1.data.sessions[0].exercises[0].set_statuses[0], 'completed')
    assert.equal(reload1.data.sessions[0].session_notes, 'Left knee felt good')

    const daySwap = buildDaySwapPlan(reload1.data.sessions[0], 0, initialActiveDayMeta(reload1.data.sessions[0]))
    const res2 = await fetch(`${base}${sessionPlanEndpointPath(stored.date, 0)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sanitizeSessionPlanPatch(daySwap.patch)),
    })
    assert.equal(res2.status, 200)

    const reload2 = await (await fetch(`${base}/programs/current`)).json()
    assert.equal(reload2.data.sessions[0].coach_notes, 'No rack needed')
    assert.equal(reload2.data.sessions[0].planned_exercises[0].name, 'Dumbbell row')
    assert.equal(reload2.data.sessions[0].alternatives[0].planned_exercises[0].name, 'Pause squat')
    assert.equal(reload2.data.sessions[0].exercises[0].kg, 100)
    assert.equal(reload2.data.sessions[0].session_notes, 'Left knee felt good')

    const dayBack = buildDaySwapPlan(reload2.data.sessions[0], 0, daySwap.nextActiveDayMeta)
    const res3 = await fetch(`${base}${sessionPlanEndpointPath(stored.date, 0)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sanitizeSessionPlanPatch(dayBack.patch)),
    })
    assert.equal(res3.status, 200)

    const reload3 = await (await fetch(`${base}/programs/current`)).json()
    assert.equal(reload3.data.sessions[0].coach_notes, 'Keep the main lifts crisp')
    assert.equal(reload3.data.sessions[0].planned_exercises[0].name, 'Pause squat')
    assert.equal(reload3.data.sessions[0].alternatives[0].label, 'Travel day')
    assert.equal(reload3.data.sessions[0].exercises[0].set_statuses[0], 'completed')
    assert.equal(reload3.data.sessions[0].session_notes, 'Left knee felt good')
    assert.equal(requests.length, 3)
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(() => resolve()))
  }
})

function createMemorySqliteAdapter(sqliteDb) {
  return {
    async execAsync(source) {
      sqliteDb.exec(source)
    },
    async runAsync(source, ...params) {
      return sqliteDb.prepare(source).run(...params)
    },
    async getFirstAsync(source, ...params) {
      const row = sqliteDb.prepare(source).get(...params)
      return row ? { ...row } : null
    },
    async getAllAsync(source, ...params) {
      return sqliteDb.prepare(source).all(...params).map(row => ({ ...row }))
    },
  }
}

function createTestOfflineEngine(existingDb) {
  const db = existingDb ?? new DatabaseSync(':memory:')
  const adapter = createMemorySqliteAdapter(db)
  const engine = createOfflineEngine({
    openDatabase: async () => adapter,
    randomUUID: () => randomUUID(),
    getErrorStatus: cause => (cause && typeof cause === 'object' && 'status' in cause ? Number(cause.status) : undefined),
  })
  return { db, engine }
}

function hydrateTestSession(session) {
  const cloned = JSON.parse(JSON.stringify(session))
  if (!cloned.completed && (cloned.planned_exercises?.length ?? 0) > 0 && cloned.exercises.length === 0) {
    cloned.exercises = cloned.planned_exercises.map((planned, index) =>
      plannedExerciseToLoggedExercise(planned, `hydrated-${index + 1}`),
    )
  }
  return cloned
}

function createUnloggedFixtureSession() {
  const base = createFixtureSession()
  return hydrateTestSession({
    ...base,
    status: 'planned',
    session_notes: '',
    exercises: [],
  })
}

function createDeferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function createIsolatedPlanServer(initialSession, options = {}) {
  let stored = JSON.parse(JSON.stringify(initialSession))
  const requests = []
  const server = createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      const url = req.url ?? ''
      const bodyText = Buffer.concat(chunks).toString('utf8')
      const body = bodyText ? JSON.parse(bodyText) : undefined
      if (options.onRequest) {
        const override = options.onRequest({ method: req.method, url, body })
        if (override) {
          res.writeHead(override.status, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(override.body ?? {}))
          return
        }
      }
      if (req.method === 'PUT' && url === `/api${sessionPlanEndpointPath(stored.date, 0)}`) {
        requests.push({ method: req.method, url, body })
        assert.equal('exercises' in body, false)
        assert.equal('session_notes' in body, false)
        stored = {
          ...stored,
          planned_exercises: body.planned_exercises,
          ...(body.coach_notes !== undefined ? { coach_notes: body.coach_notes } : {}),
          ...(body.alternatives !== undefined ? { alternatives: body.alternatives } : {}),
        }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ data: { success: true }, error: null }))
        return
      }
      if (req.method === 'PUT' && url === `/api/sessions/current/${encodeURIComponent(stored.date)}/0`) {
        requests.push({ method: req.method, url, body })
        const { session_id: _sessionId, ...sessionBody } = body
        stored = { ...stored, ...sessionBody }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ data: { success: true, session: stored }, error: null }))
        return
      }
      res.writeHead(404)
      res.end()
    })
  })
  return {
    server,
    getStored: () => stored,
    requests,
  }
}

test('delayed online plan swap preserves concurrent edits and keeps clean unlogged hydration consistent', async () => {
  const unlogged = createUnloggedFixtureSession()
  const { server, getStored, requests } = createIsolatedPlanServer({ ...unlogged, exercises: [] })
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    const base = `http://127.0.0.1:${port}/api`

    let editorState = {
      baseline: JSON.parse(JSON.stringify(unlogged)),
      localSession: JSON.parse(JSON.stringify(unlogged)),
      hadServerExercises: false,
      drafts: {},
    }

    const swap = buildExerciseSwapPlan(editorState.localSession, 0, 0)
    assert.ok(swap)
    const gate = createDeferred()

    const pendingSwap = executePlanSwapTransaction({
      date: editorState.baseline.date,
      sessionIndex: 0,
      patch: swap.patch,
      getLatestState: () => editorState,
      updateState: updater => {
        editorState = updater(editorState)
      },
      hydrateSession: hydrateTestSession,
      sendOnline: async (date, index, patch) => {
        await gate.promise
        const response = await fetch(`${base}${sessionPlanEndpointPath(date, index)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        })
        assert.equal(response.status, 200)
        return response.json()
      },
      isOfflineError: () => false,
      isQueueable: isQueueableMutation,
      saveOfflineDraft: async () => undefined,
      queueOfflinePlan: async () => {},
    })

    editorState = {
      ...editorState,
      localSession: {
        ...editorState.localSession,
        session_notes: 'Edited mid-swap',
        exercises: editorState.localSession.exercises.map((exercise, index) =>
          index === 0
            ? {
                ...exercise,
                kg: 145,
                set_statuses: ['completed', 'pending', 'pending'],
                sets_data: [
                  { reps: 4, kg: 145, rpe: 8 },
                  { reps: 4, kg: 140, rpe: null },
                  { reps: 4, kg: 140, rpe: null },
                ],
              }
            : exercise,
        ),
      },
      drafts: { '0:0:kg': '145', 'session:session_notes': 'Edited mid-swap' },
    }

    gate.resolve()
    const outcome = await pendingSwap
    assert.deepEqual(outcome, { status: 'online' })
    assert.equal(requests.length, 1)
    assert.equal(getStored().planned_exercises[0].name, 'Pause squat')
    assert.deepEqual(getStored().exercises, [])
    assert.equal(getStored().session_notes, '')

    assert.equal(editorState.localSession.planned_exercises[0].name, 'Pause squat')
    assert.equal(editorState.localSession.session_notes, 'Edited mid-swap')
    assert.equal(editorState.localSession.exercises[0].kg, 145)
    assert.equal(editorState.localSession.exercises[0].set_statuses[0], 'completed')
    assert.deepEqual(editorState.drafts, { '0:0:kg': '145', 'session:session_notes': 'Edited mid-swap' })
    assert.equal(editorState.baseline.planned_exercises[0].name, 'Pause squat')
    assert.equal(editorState.baseline.session_notes, '')
    assert.notEqual(JSON.stringify(editorState.baseline), JSON.stringify(editorState.localSession))

    const cleanState = applyPlanSwapToEditorState(
      {
        baseline: JSON.parse(JSON.stringify(unlogged)),
        localSession: JSON.parse(JSON.stringify(unlogged)),
        hadServerExercises: false,
        drafts: {},
      },
      swap.patch,
      hydrateTestSession,
    )
    assert.equal(cleanState.localSession.planned_exercises[0].name, 'Pause squat')
    assert.equal(cleanState.localSession.exercises[0].name, 'Pause squat')
    assert.equal(JSON.stringify(cleanState.baseline), JSON.stringify(cleanState.localSession))
    assert.deepEqual(cleanState.drafts, {})
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(() => resolve()))
  }
})

test('delayed offline plan swap preserves edits made during HTTP failure and SQLite queue awaits', async () => {
  const { db, engine } = createTestOfflineEngine()
  const partition = partitionKey('person-1', 'athlete-1')
  const fixture = createFixtureSession()
  const { server, getStored } = createIsolatedPlanServer(fixture)
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    const base = `http://127.0.0.1:${port}/api`

    let editorState = {
      baseline: JSON.parse(JSON.stringify(fixture)),
      localSession: JSON.parse(JSON.stringify(fixture)),
      hadServerExercises: true,
      drafts: {},
    }

    const daySwap = buildDaySwapPlan(editorState.localSession, 0, initialActiveDayMeta(editorState.localSession))
    assert.ok(daySwap)
    const httpGate = createDeferred()

    const offlineSwap = executePlanSwapTransaction({
      date: editorState.baseline.date,
      sessionIndex: 0,
      patch: daySwap.patch,
      getLatestState: () => editorState,
      updateState: updater => {
        editorState = updater(editorState)
      },
      hydrateSession: hydrateTestSession,
      sendOnline: async () => {
        await httpGate.promise
        throw new TypeError('Network request failed')
      },
      isOfflineError: error => error instanceof TypeError,
      isQueueable: isQueueableMutation,
      saveOfflineDraft: async (sessionId, session) => {
        const record = sessionDraftKey(sessionId)
        const saved = await engine.saveDraft(record, session, partition)
        return { record, version: saved.version, value: saved.value }
      },
      queueOfflinePlan: async ({ url, data, draft }) => {
        await engine.acquireMutation(
          {
            method: 'PUT',
            url,
            data,
            draft: draft ? { record: draft.record, version: draft.version, snapshot: canonicalSnapshot(draft.value) } : null,
          },
          partition,
        )
      },
    })

    editorState = {
      ...editorState,
      localSession: {
        ...editorState.localSession,
        session_notes: 'Concurrent note during failed HTTP swap',
        exercises: editorState.localSession.exercises.map((exercise, index) =>
          index === 0 ? { ...exercise, kg: 105 } : exercise,
        ),
      },
      drafts: { '0:0:kg': '105', 'session:session_notes': 'Concurrent note during failed HTTP swap' },
    }

    httpGate.reject(new TypeError('Network request failed'))
    const outcome = await offlineSwap
    assert.deepEqual(outcome, { status: 'offline' })

    assert.equal(editorState.localSession.coach_notes, 'No rack needed')
    assert.equal(editorState.localSession.planned_exercises[0].name, 'Dumbbell row')
    assert.equal(editorState.localSession.session_notes, 'Concurrent note during failed HTTP swap')
    assert.equal(editorState.localSession.exercises[0].kg, 105)
    assert.notEqual(JSON.stringify(editorState.baseline), JSON.stringify(editorState.localSession))

    const storedDraft = await engine.readDraft(sessionDraftKey(fixture.id), partition)
    assert.ok(storedDraft)
    assert.equal(storedDraft.value.planned_exercises[0].name, 'Dumbbell row')
    assert.equal(storedDraft.value.session_notes, 'Concurrent note during failed HTTP swap')
    assert.equal(storedDraft.value.exercises[0].kg, 105)

    const queued = await engine.listMutations(partition)
    assert.equal(queued.length, 1)
    assert.equal(queued[0].draft_version, null)

    await engine.synchronizePendingMutations(
      async record => {
        const res = await fetch(`${base}${record.url}`, {
          method: record.method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(record.data),
        })
        return { status: res.status, data: await res.json() }
      },
      partition,
      () => ({ person: 'person-1', athlete: 'athlete-1' }),
      {
        shouldDeferDraftCleanup: ({ remaining, completed }) =>
          remaining.some(item => isSameSessionMutation(item, completed)),
        fallbackDraftBinding: fallbackSessionDraftBinding,
      },
    )

    assert.equal((await engine.listMutations(partition)).length, 0)
    assert.equal(getStored().planned_exercises[0].name, 'Dumbbell row')
    assert.equal(getStored().coach_notes, 'No rack needed')
    assert.equal(getStored().exercises[0].kg, 100)
    assert.equal(getStored().session_notes, 'Left knee felt good')

    const preservedDraft = await engine.readDraft(sessionDraftKey(fixture.id), partition)
    assert.ok(preservedDraft)
    assert.equal(preservedDraft.value.session_notes, 'Concurrent note during failed HTTP swap')
    assert.equal(preservedDraft.value.exercises[0].kg, 105)

    const { db: db2, engine: engine2 } = createTestOfflineEngine()
    try {
      let editorState2 = {
        baseline: JSON.parse(JSON.stringify(fixture)),
        localSession: JSON.parse(JSON.stringify(fixture)),
        hadServerExercises: true,
        drafts: {},
      }
      const exSwap2 = buildExerciseSwapPlan(editorState2.localSession, 0, 0)
      assert.ok(exSwap2)
      const queueEntered = createDeferred()
      const queueGate = createDeferred()

      const swapDuringQueue = executePlanSwapTransaction({
        date: editorState2.baseline.date,
        sessionIndex: 0,
        patch: exSwap2.patch,
        getLatestState: () => editorState2,
        updateState: updater => {
          editorState2 = updater(editorState2)
        },
        hydrateSession: hydrateTestSession,
        sendOnline: async () => {
          throw new TypeError('Offline')
        },
        isOfflineError: error => error instanceof TypeError,
        isQueueable: isQueueableMutation,
        saveOfflineDraft: async (sessionId, session) => {
          const record = sessionDraftKey(sessionId)
          const saved = await engine2.saveDraft(record, session, partition)
          return { record, version: saved.version, value: saved.value }
        },
        queueOfflinePlan: async ({ url, data, draft }) => {
          await engine2.acquireMutation(
            {
              method: 'PUT',
              url,
              data,
              draft: draft ? { record: draft.record, version: draft.version, snapshot: canonicalSnapshot(draft.value) } : null,
            },
            partition,
          )
          queueEntered.resolve()
          await queueGate.promise
        },
      })

      await queueEntered.promise
      editorState2 = {
        ...editorState2,
        localSession: {
          ...editorState2.localSession,
          session_notes: 'Edited while queue awaited',
        },
        drafts: { 'session:session_notes': 'Edited while queue awaited' },
      }
      queueGate.resolve()

      assert.deepEqual(await swapDuringQueue, { status: 'offline' })
      assert.equal(editorState2.localSession.planned_exercises[0].name, 'Pause squat')
      assert.equal(editorState2.localSession.session_notes, 'Edited while queue awaited')

      const latestDraft = await engine2.readDraft(sessionDraftKey(fixture.id), partition)
      assert.ok(latestDraft)
      assert.equal(latestDraft.value.planned_exercises[0].name, 'Pause squat')
      assert.equal(latestDraft.value.session_notes, 'Edited while queue awaited')

      await engine2.synchronizePendingMutations(
        async () => ({ status: 200, data: { success: true } }),
        partition,
        () => ({ person: 'person-1', athlete: 'athlete-1' }),
        {
          shouldDeferDraftCleanup: ({ remaining, completed }) =>
            remaining.some(item => isSameSessionMutation(item, completed)),
          fallbackDraftBinding: fallbackSessionDraftBinding,
        },
      )
      assert.equal((await engine2.listMutations(partition)).length, 0)
      const afterReplay = await engine2.readDraft(sessionDraftKey(fixture.id), partition)
      assert.ok(afterReplay)
      assert.equal(afterReplay.value.session_notes, 'Edited while queue awaited')
    } finally {
      db2.close()
    }
  } finally {
    db.close()
    server.closeAllConnections()
    await new Promise(resolve => server.close(() => resolve()))
  }
})

test('successful offline replay dequeues plan swap and atomically cleans up acknowledged draft', async () => {
  const { db, engine } = createTestOfflineEngine()
  const partition = partitionKey('person-1', 'athlete-1')
  const fixture = createFixtureSession()
  const { server, getStored, requests } = createIsolatedPlanServer(fixture)
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    const base = `http://127.0.0.1:${port}/api`

    let editorState = {
      baseline: JSON.parse(JSON.stringify(fixture)),
      localSession: JSON.parse(JSON.stringify(fixture)),
      hadServerExercises: true,
      drafts: {},
    }
    const swap = buildExerciseSwapPlan(editorState.localSession, 0, 0)
    assert.ok(swap)

    const outcome = await executePlanSwapTransaction({
      date: editorState.baseline.date,
      sessionIndex: 0,
      patch: swap.patch,
      getLatestState: () => editorState,
      updateState: updater => {
        editorState = updater(editorState)
      },
      hydrateSession: hydrateTestSession,
      sendOnline: async () => {
        throw new TypeError('Offline')
      },
      isOfflineError: error => error instanceof TypeError,
      isQueueable: isQueueableMutation,
      saveOfflineDraft: async (sessionId, session) => {
        const record = sessionDraftKey(sessionId)
        const saved = await engine.saveDraft(record, session, partition)
        return { record, version: saved.version, value: saved.value }
      },
      queueOfflinePlan: async ({ url, data, draft }) => {
        await engine.acquireMutation(
          {
            method: 'PUT',
            url,
            data,
            draft: draft ? { record: draft.record, version: draft.version, snapshot: canonicalSnapshot(draft.value) } : null,
          },
          partition,
        )
      },
    })
    assert.deepEqual(outcome, { status: 'offline' })

    const draftBefore = await engine.readDraft(sessionDraftKey(fixture.id), partition)
    assert.ok(draftBefore)
    assert.equal(draftBefore.value.planned_exercises[0].name, 'Pause squat')
    assert.equal((await engine.listMutations(partition)).length, 1)

    let queueNotified = 0
    await engine.synchronizePendingMutations(
      async record => {
        const listedDuringSend = await engine.listMutations(partition)
        assert.equal(listedDuringSend.some(item => item.id === record.id), true)
        const res = await fetch(`${base}${record.url}`, {
          method: record.method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(record.data),
        })
        return { status: res.status, data: await res.json() }
      },
      partition,
      () => ({ person: 'person-1', athlete: 'athlete-1' }),
      {
        shouldDeferDraftCleanup: ({ remaining, completed }) =>
          remaining.some(item => isSameSessionMutation(item, completed)),
        fallbackDraftBinding: fallbackSessionDraftBinding,
        onQueueChanged: () => {
          queueNotified += 1
        },
      },
    )

    assert.equal(queueNotified, 1)
    assert.equal(requests.length, 1)
    assert.equal(getStored().planned_exercises[0].name, 'Pause squat')
    assert.equal(getStored().exercises[0].kg, 100)
    assert.equal(getStored().session_notes, 'Left knee felt good')
    assert.equal((await engine.listMutations(partition)).length, 0)
    assert.equal(await engine.readDraft(sessionDraftKey(fixture.id), partition), undefined)
  } finally {
    db.close()
    server.closeAllConnections()
    await new Promise(resolve => server.close(() => resolve()))
  }
})

test('offline replay preserves newer drafts, later queued mutations, and atomic compare-and-delete', async () => {
  const { db, engine } = createTestOfflineEngine()
  const partition = partitionKey('person-1', 'athlete-1')
  const fixture = createFixtureSession()
  const recordKey = sessionDraftKey(fixture.id)
  let failSessionPut = true
  const { server, getStored } = createIsolatedPlanServer(fixture, {
    onRequest: ({ method, url }) => {
      if (method === 'PUT' && url === `/api/sessions/current/${encodeURIComponent(fixture.date)}/0` && failSessionPut) {
        return { status: 500, body: { data: null, error: 'Temporary failure' } }
      }
      return null
    },
  })
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    const base = `http://127.0.0.1:${port}/api`

    const syncOptions = {
      shouldDeferDraftCleanup: ({ remaining, completed }) =>
        remaining.some(item => isSameSessionMutation(item, completed)),
      fallbackDraftBinding: fallbackSessionDraftBinding,
    }
    const sendToServer = async record => {
      const res = await fetch(`${base}${record.url}`, {
        method: record.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(record.data),
      })
      const payload = await res.json()
      if (res.status >= 500) {
        const error = new Error('Server error')
        error.status = res.status
        throw error
      }
      return { status: res.status, data: payload }
    }

    const swap = buildExerciseSwapPlan(fixture, 0, 0)
    assert.ok(swap)
    const swappedSession = { ...fixture, planned_exercises: swap.patch.planned_exercises }
    const draftV1 = await engine.saveDraft(recordKey, swappedSession, partition)
    await engine.acquireMutation(
      {
        method: 'PUT',
        url: sessionPlanEndpointPath(fixture.date, 0),
        data: sanitizeSessionPlanPatch(swap.patch),
        draft: draftBindingFromDraft(recordKey, draftV1),
      },
      partition,
    )

    const newerEditedSession = { ...swappedSession, session_notes: 'Newer unqueued edit' }
    const draftV2 = await engine.saveDraft(recordKey, newerEditedSession, partition)
    assert.notEqual(draftV2.version, draftV1.version)

    await engine.synchronizePendingMutations(
      sendToServer,
      partition,
      () => ({ person: 'person-1', athlete: 'athlete-1' }),
      syncOptions,
    )

    assert.equal((await engine.listMutations(partition)).length, 0)
    const preservedAfterNewerEdit = await engine.readDraft(recordKey, partition)
    assert.ok(preservedAfterNewerEdit)
    assert.equal(preservedAfterNewerEdit.version, draftV2.version)
    assert.equal(preservedAfterNewerEdit.value.session_notes, 'Newer unqueued edit')

    const daySwap = buildDaySwapPlan(swappedSession, 0, initialActiveDayMeta(swappedSession))
    assert.ok(daySwap)
    const daySwappedSession = {
      ...swappedSession,
      planned_exercises: daySwap.patch.planned_exercises,
      coach_notes: daySwap.patch.coach_notes,
      alternatives: daySwap.patch.alternatives,
    }
    const draftM1 = await engine.saveDraft(recordKey, daySwappedSession, partition)
    await engine.acquireMutation(
      {
        method: 'PUT',
        url: sessionPlanEndpointPath(fixture.date, 0),
        data: sanitizeSessionPlanPatch(daySwap.patch),
        draft: draftBindingFromDraft(recordKey, draftM1),
      },
      partition,
    )

    const fullEditedSession = {
      ...daySwappedSession,
      session_notes: 'Final athlete save after day swap',
      exercises: daySwappedSession.exercises.map((exercise, index) =>
        index === 0 ? { ...exercise, kg: 112.5 } : exercise,
      ),
    }
    const draftM2 = await engine.saveDraft(recordKey, fullEditedSession, partition)
    await engine.acquireMutation(
      {
        method: 'PUT',
        url: `/sessions/current/${encodeURIComponent(fixture.date)}/0`,
        data: { ...fullEditedSession, session_id: fixture.id },
        draft: draftBindingFromDraft(recordKey, draftM2),
      },
      partition,
    )

    await engine.synchronizePendingMutations(
      sendToServer,
      partition,
      () => ({ person: 'person-1', athlete: 'athlete-1' }),
      syncOptions,
    )

    const remainingAfterFirstPass = await engine.listMutations(partition)
    assert.equal(remainingAfterFirstPass.length, 1)
    assert.equal(remainingAfterFirstPass[0].url, `/sessions/current/${encodeURIComponent(fixture.date)}/0`)
    assert.equal(remainingAfterFirstPass[0].status, 'failed')
    const draftWhileM2Pending = await engine.readDraft(recordKey, partition)
    assert.ok(draftWhileM2Pending)
    assert.equal(draftWhileM2Pending.version, draftM2.version)
    assert.equal(draftWhileM2Pending.value.exercises[0].kg, 112.5)

    failSessionPut = false
    await engine.resumeMutations(partition)
    await engine.synchronizePendingMutations(
      sendToServer,
      partition,
      () => ({ person: 'person-1', athlete: 'athlete-1' }),
      syncOptions,
    )

    assert.equal((await engine.listMutations(partition)).length, 0)
    assert.equal(await engine.readDraft(recordKey, partition), undefined)
    assert.equal(getStored().planned_exercises[0].name, 'Dumbbell row')
    assert.equal(getStored().exercises[0].kg, 112.5)
    assert.equal(getStored().session_notes, 'Final athlete save after day swap')

    const concurrentV1 = await engine.saveDraft(recordKey, fullEditedSession, partition)
    await engine.acquireMutation(
      {
        method: 'PUT',
        url: sessionPlanEndpointPath(fixture.date, 0),
        data: sanitizeSessionPlanPatch(swap.patch),
        draft: draftBindingFromDraft(recordKey, concurrentV1),
      },
      partition,
    )
    let concurrentV2
    await engine.synchronizePendingMutations(
      async () => {
        concurrentV2 = await engine.saveDraft(
          recordKey,
          { ...fullEditedSession, session_notes: 'Saved concurrently during send' },
          partition,
        )
        return { status: 200, data: { success: true } }
      },
      partition,
      () => ({ person: 'person-1', athlete: 'athlete-1' }),
      syncOptions,
    )
    const afterConcurrent = await engine.readDraft(recordKey, partition)
    assert.ok(afterConcurrent)
    assert.equal(afterConcurrent.version, concurrentV2.version)
    assert.equal(afterConcurrent.value.session_notes, 'Saved concurrently during send')

    const legacyDb = new DatabaseSync(':memory:')
    try {
      legacyDb.exec(`
        CREATE TABLE drafts (id TEXT PRIMARY KEY, partition TEXT, value TEXT, updated_at INTEGER);
        CREATE TABLE pending_mutations (
          id TEXT PRIMARY KEY,
          partition TEXT,
          person_pk TEXT,
          athlete_pk TEXT,
          method TEXT,
          url TEXT,
          data TEXT,
          fingerprint TEXT,
          created_at INTEGER,
          updated_at INTEGER,
          status TEXT CHECK(status IN ('pending','failed','blocked')),
          error TEXT,
          lease_token TEXT,
          lease_until INTEGER
        );
      `)
      const legacyId = draftRowId(partition, recordKey)
      legacyDb.prepare('INSERT INTO drafts (id, partition, value, updated_at) VALUES (?, ?, ?, ?)').run(
        legacyId,
        partition,
        JSON.stringify(fixture),
        1000,
      )
      const legacyPlanPatch = sanitizeSessionPlanPatch(swap.patch)
      legacyDb.prepare(
        'INSERT INTO pending_mutations (id, partition, person_pk, athlete_pk, method, url, data, fingerprint, created_at, updated_at, status, error, lease_token, lease_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        JSON.stringify([partition, 'legacy-plan']),
        partition,
        'person-1',
        'athlete-1',
        'PUT',
        sessionPlanEndpointPath(fixture.date, 0),
        JSON.stringify(legacyPlanPatch),
        mutationFingerprint('PUT', sessionPlanEndpointPath(fixture.date, 0), legacyPlanPatch),
        1001,
        1001,
        'pending',
        null,
        null,
        null,
      )
      const { engine: legacyEngine } = createTestOfflineEngine(legacyDb)
      await legacyEngine.synchronizePendingMutations(
        async () => ({ status: 200, data: { success: true } }),
        partition,
        () => ({ person: 'person-1', athlete: 'athlete-1' }),
        syncOptions,
      )
      assert.equal((await legacyEngine.listMutations(partition)).length, 0)
      assert.ok(await legacyEngine.readDraft(recordKey, partition))

      const legacyFullPayload = { ...fixture, session_id: fixture.id }
      const legacyFullUrl = `/sessions/current/${encodeURIComponent(fixture.date)}/0`
      legacyDb.prepare(
        'INSERT INTO pending_mutations (id, partition, person_pk, athlete_pk, method, url, data, fingerprint, created_at, updated_at, status, error, lease_token, lease_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        JSON.stringify([partition, 'legacy-full']),
        partition,
        'person-1',
        'athlete-1',
        'PUT',
        legacyFullUrl,
        JSON.stringify(legacyFullPayload),
        mutationFingerprint('PUT', legacyFullUrl, legacyFullPayload),
        1002,
        1002,
        'pending',
        null,
        null,
        null,
      )
      await legacyEngine.synchronizePendingMutations(
        async () => ({ status: 200, data: { success: true } }),
        partition,
        () => ({ person: 'person-1', athlete: 'athlete-1' }),
        syncOptions,
      )
      assert.equal((await legacyEngine.listMutations(partition)).length, 0)
      assert.equal(await legacyEngine.readDraft(recordKey, partition), undefined)
    } finally {
      legacyDb.close()
    }
  } finally {
    db.close()
    server.closeAllConnections()
    await new Promise(resolve => server.close(() => resolve()))
  }
})
