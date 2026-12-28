import assert from 'node:assert/strict'
import test from 'node:test'
import type { AssistantHistoryTurn } from '../../api/assistant'
import { activeJobIdForTurn, fetchableJobId, orderHistoryTurns } from './assistantTurns'

test('orderHistoryTurns returns turns chronologically ascending', () => {
  const turns: AssistantHistoryTurn[] = [
    { id: 'msg_2', status: 'succeeded', created_at: '2026-12-27T01:02:00Z', summary: 'second' },
    { id: 'msg_1', status: 'succeeded', created_at: '2026-12-27T01:01:00Z', summary: 'first' },
  ]
  const ordered = orderHistoryTurns(turns)
  assert.deepEqual(ordered.map((turn) => turn.id), ['msg_1', 'msg_2'])
})

test('activeJobIdForTurn never returns historical msg_ IDs or terminal turns', () => {
  assert.equal(activeJobIdForTurn(undefined), undefined)
  assert.equal(activeJobIdForTurn({ id: 'msg_123', status: 'running', created_at: '2026-12-27T01:00:00Z', summary: '' }), undefined)
  assert.equal(activeJobIdForTurn({ id: 'msg_123', status: 'succeeded', created_at: '2026-12-27T01:00:00Z', summary: '' }), undefined)
  assert.equal(activeJobIdForTurn({ id: 'msg_123', job_id: 'job-uuid-1', status: 'running', created_at: '2026-12-27T01:00:00Z', summary: '' }), 'job-uuid-1')
  assert.equal(activeJobIdForTurn({ id: 'job-uuid-2', status: 'queued', created_at: '2026-12-27T01:00:00Z', summary: '' }), 'job-uuid-2')
  assert.equal(activeJobIdForTurn({ id: 'job-uuid-2', status: 'queued', created_at: '2026-12-27T01:00:00Z', summary: '' }, 'conv-ro'), undefined)
})

test('fetchableJobId skips msg_ IDs and active job id', () => {
  assert.equal(fetchableJobId('msg_abc', 'job-1'), undefined)
  assert.equal(fetchableJobId('job-1', 'job-1'), undefined)
  assert.equal(fetchableJobId('job-2', 'job-1'), 'job-2')
})
