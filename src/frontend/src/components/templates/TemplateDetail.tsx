import React, { useState } from 'react'
import { Stack, Group, Title, Button, Text, Badge, Divider, LoadingOverlay, Grid, Modal, Alert } from '@mantine/core'
import { Edit2, Eye, EyeOff, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Template } from '@powerlifting/types'
import { SessionGrid } from './SessionGrid'
import { EvaluationPanel } from './EvaluationPanel'
import { TemplateMuscleWorkload } from './TemplateMuscleWorkload'
import { ApplyModal } from './ApplyModal'
import { MaxResolutionGate } from './MaxResolutionGate'
import { confirmApplyTemplate, deleteTemplate, publishTemplate, unpublishTemplate } from '../../api/client'
import { useProgramStore } from '../../store/programStore'
import { useNavigate } from 'react-router'
import { templateEditRoute } from '../../utils/templateRoutes'

interface Props {
  template: Template
  templateSk?: string
  onRefresh: () => void
  readOnly?: boolean
}

export const TemplateDetail: React.FC<Props> = ({ template, templateSk, onRefresh, readOnly }) => {
  const { t } = useTranslation()
  const [applyModalOpened, setApplyModalOpened] = useState(false)
  const [missingMaxes, setMissingMaxes] = useState<string[] | null>(null)
  const [applyData, setApplyData] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [deleteOpened, setDeleteOpened] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const navigate = useNavigate()
  const resolvedTemplateSk = template.sk || templateSk
  const canEdit = !readOnly && Boolean(resolvedTemplateSk) && template.is_owner === true

  const handleApply = async (res: any) => {
    if (res.missing_maxes && res.missing_maxes.length > 0) {
      setMissingMaxes(res.missing_maxes)
      setApplyData(res)
      setApplyModalOpened(false)
    } else {
      if (!resolvedTemplateSk) return
      setLoading(true)
      try {
        await confirmApplyTemplate(resolvedTemplateSk, {
          start_date: res.start_date,
          week_start_day: res.week_start_day,
          target: res.target,
          operation_id: res.confirmKey
        })
        await useProgramStore.getState().loadProgram().catch(() => {})
        setApplyModalOpened(false)
        navigate('/designer/sessions')
      } finally {
        setLoading(false)
      }
    }
  }

  const handlePublishToggle = async () => {
    if (!resolvedTemplateSk || !canEdit) return
    setLoading(true)
    try {
      if (template.meta.published === false) {
        await publishTemplate(resolvedTemplateSk)
      } else {
        await unpublishTemplate(resolvedTemplateSk)
      }
      onRefresh()
    } finally {
      setLoading(false)
    }
  }

  const handleConfirmApply = async (backfilled_maxes: Record<string, number>) => {
    if (!resolvedTemplateSk) return
    setLoading(true)
    try {
      await confirmApplyTemplate(resolvedTemplateSk, {
        backfilled_maxes,
        start_date: applyData.start_date,
        week_start_day: applyData.week_start_day,
        target: applyData.target,
        operation_id: applyData.confirmKey
      })
      await useProgramStore.getState().loadProgram().catch(() => {})
      navigate('/designer/sessions')
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  const handleDelete = async () => {
    if (!resolvedTemplateSk) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteTemplate(resolvedTemplateSk)
      navigate('/designer/templates')
    } catch (err: any) {
      setDeleteError(err?.message ?? 'Delete failed')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Stack gap="xl">
      <LoadingOverlay visible={loading} />
      <Modal opened={deleteOpened} onClose={() => setDeleteOpened(false)} title={t('templates.deleteTitle')} centered>
        <Stack gap="md">
          <Text size="sm">{t('templates.deleteBody', { name: template.meta.name })}</Text>
          {deleteError && <Alert color="red">{deleteError}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setDeleteOpened(false)} disabled={deleting}>{t('common.cancel')}</Button>
            <Button color="red" onClick={handleDelete} loading={deleting}>{t('templates.deleteButton')}</Button>
          </Group>
        </Stack>
      </Modal>
      <Group justify="space-between" wrap="wrap" gap="md">
        <Stack gap={4}>
          <Group gap="sm" wrap="wrap">
            <Title order={2}>{template.meta.name}</Title>
            {template.meta.published === false && <Badge color="yellow">Draft</Badge>}
            {template.meta.archived && <Badge color="gray">Archived</Badge>}
          </Group>
          <Text size="sm" c="dimmed">
            {template.meta.estimated_weeks} Weeks • {template.meta.days_per_week} Days/Week
          </Text>
        </Stack>

        <Group wrap="wrap" gap="xs">
          <Button
            variant="default"
            leftSection={template.meta.published === false ? <Eye size={16} /> : <EyeOff size={16} />}
            onClick={handlePublishToggle}
            disabled={!canEdit}
          >
            {template.meta.published === false ? t('templates.publish') : t('templates.unpublish')}
          </Button>
          <Button
            variant="default"
            leftSection={<Edit2 size={16} />}
            onClick={() => resolvedTemplateSk && navigate(templateEditRoute(resolvedTemplateSk))}
            disabled={!canEdit}
          >
            {t('common.edit')}
          </Button>
          <Button
            variant="default"
            color="red"
            leftSection={<Trash2 size={16} />}
            onClick={() => setDeleteOpened(true)}
            disabled={!canEdit}
          >
            {t('common.delete')}
          </Button>
          <Button
            size="lg"
            onClick={() => setApplyModalOpened(true)}
            disabled={!resolvedTemplateSk || readOnly}
          >
            {t('templates.applyButton')}
          </Button>
        </Group>
      </Group>

      <Divider />

      <Grid gap="lg" align="flex-start">
        <Grid.Col span={{ base: 12, md: 8 }}>
          <Stack gap="lg">
          <Title order={3}>Sessions</Title>
          <SessionGrid template={template} />
          </Stack>
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 4 }}>
          <Stack gap="lg">
          <Title order={3}>AI Analysis</Title>
          <EvaluationPanel
            sk={resolvedTemplateSk ?? ''}
            evaluation={template.meta.ai_evaluation ?? null}
            programContext={template.meta.ai_evaluation_context ?? template.meta.program_context ?? ''}
            onRefresh={onRefresh}
            readOnly={readOnly}
          />
          </Stack>
        </Grid.Col>
      </Grid>

      <TemplateMuscleWorkload template={template} />

      <ApplyModal 
        opened={applyModalOpened} 
        onClose={() => setApplyModalOpened(false)} 
        sk={resolvedTemplateSk ?? ''}
        onApply={handleApply}
      />

      {missingMaxes && (
        <MaxResolutionGate 
          missingMaxes={missingMaxes}
          onResolved={handleConfirmApply}
          onCancel={() => setMissingMaxes(null)}
        />
      )}
    </Stack>
  )
}
