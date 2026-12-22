import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Plus } from 'lucide-react'
import { Stack, Group, Title, Text, TextInput, Textarea, Button, Alert, Divider } from '@mantine/core'
import type { TemplateSession } from '@powerlifting/types'
import { createBlankTemplate, fetchTemplate, updateTemplate } from '../api/client'
import { useAuth } from '@/auth/AuthProvider'
import { templateEditRoute } from '../utils/templateRoutes'
import { TemplateSessionsEditor } from '../components/templates/TemplateSessionsEditor'

export default function TemplateCreatePage() {
  const { readOnly } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ name: '', description: '', program_context: '', estimated_weeks: 4, days_per_week: 3 })
  const [sessions, setSessions] = useState<TemplateSession[]>([])
  const [showSessions, setShowSessions] = useState(false)
  const [nameError, setNameError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const sessionsExpanded = showSessions || sessions.length > 0

  async function handleCreate() {
    if (!form.name.trim()) {
      setNameError(true)
      return
    }
    setNameError(false)
    setSaving(true)
    setError(null)
    try {
      const { sk } = await createBlankTemplate({
        name: form.name.trim(),
        description: form.description || undefined,
        program_context: form.program_context || undefined,
        estimated_weeks: form.estimated_weeks,
        days_per_week: form.days_per_week,
      })
      if (sessions.length > 0) {
        const created = await fetchTemplate(sk)
        await updateTemplate(sk, { ...created, sessions })
      }
      navigate(templateEditRoute(sk))
    } catch (e: any) {
      setError(e?.message ?? 'Failed to create template')
      setSaving(false)
    }
  }

  return (
    <Stack gap="lg" maw={sessionsExpanded ? 960 : 600}>
      <Group gap="xs" wrap="wrap">
        <Text component={Link} to="/designer" size="sm" c="dimmed" style={{ textDecoration: 'none' }}>
          Designer
        </Text>
        <Text c="dimmed">/</Text>
        <Text component={Link} to="/designer/templates" size="sm" c="dimmed" style={{ textDecoration: 'none' }}>
          Template Library
        </Text>
        <Text c="dimmed">/</Text>
        <Title order={2}>New Template</Title>
      </Group>

      {error && (
        <Alert color="red" title="Error">
          {error}
        </Alert>
      )}

      <Stack gap="md" maw={600}>
        <TextInput
          label="Name"
          required
          value={form.name}
          onChange={(e) => {
            const val = e.currentTarget.value
            setForm(f => ({ ...f, name: val }))
          }}
          error={nameError ? 'Name is required' : undefined}
          disabled={readOnly}
          data-testid="template-create-name"
        />
        <Textarea
          label="Description"
          value={form.description}
          onChange={(e) => {
            const val = e.currentTarget.value
            setForm(f => ({ ...f, description: val }))
          }}
          autosize
          minRows={2}
          disabled={readOnly}
        />
        <Textarea
          label="Program Context"
          description="Additional context"
          value={form.program_context}
          onChange={(e) => setForm(f => ({ ...f, program_context: e.currentTarget.value }))}
          autosize
          minRows={2}
          maxLength={4000}
          disabled={readOnly}
        />
        <TextInput
          type="number"
          label="Estimated Weeks"
          value={form.estimated_weeks}
          onChange={(e) => { const raw = e.currentTarget.value; setForm(f => ({ ...f, estimated_weeks: Number(raw) || 4 })) }}
          disabled={readOnly}
        />
        <TextInput
          type="number"
          label="Days Per Week"
          value={form.days_per_week}
          onChange={(e) => { const raw = e.currentTarget.value; setForm(f => ({ ...f, days_per_week: Number(raw) || 3 })) }}
          disabled={readOnly}
        />
      </Stack>

      {sessionsExpanded ? (
        <>
          <Divider />
          <Stack gap="sm">
            <Title order={3}>Sessions</Title>
            <TemplateSessionsEditor
              sessions={sessions}
              onChange={setSessions}
              disabled={readOnly || saving}
            />
          </Stack>
        </>
      ) : (
        <Group gap="xs">
          <Button
            size="compact-xs"
            variant="subtle"
            leftSection={<Plus size={12} />}
            onClick={() => setShowSessions(true)}
            disabled={readOnly || saving}
            data-testid="template-create-toggle-sessions"
          >
            Add sessions
          </Button>
        </Group>
      )}

      <Group gap="xs">
        <Button onClick={handleCreate} loading={saving} disabled={saving || readOnly} data-testid="template-create-submit">
          Create Template
        </Button>
        <Button variant="default" component={Link} to="/designer/templates">
          Cancel
        </Button>
      </Group>
    </Stack>
  )
}
