import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useDropzone } from 'react-dropzone'
import { Alert, Button, Group, LoadingOverlay, Paper, Stack, Text, Textarea, Title } from '@mantine/core'
import { Upload } from 'lucide-react'
import { fetchTemplateImport, uploadTemplateImport } from '../api/client'
import { cancelJob } from '../api/jobs'
import type { TemplateImportJob } from '@powerlifting/types'
import { templateEditRoute } from '../utils/templateRoutes'
import { useAuth } from '@/auth/AuthProvider'

export default function TemplateImportPage() {
  const { readOnly } = useAuth()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const jobId = searchParams.get('job_id')
  const [job, setJob] = useState<TemplateImportJob | null>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [instructions, setInstructions] = useState('')

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    if (!acceptedFiles.length || readOnly) return
    setUploading(true)
    setError(null)
    try {
      const created = await uploadTemplateImport(acceptedFiles[0], instructions)
      setJob(created)
      setSearchParams({ job_id: created.job_id })
    } catch (err: any) {
      setError(err?.message ?? 'Template import failed')
    } finally {
      setUploading(false)
    }
  }, [instructions, readOnly, setSearchParams])

  useEffect(() => {
    if (!jobId || (job?.job_id === jobId && job.status === 'succeeded')) return
    fetchTemplateImport(jobId)
      .then(setJob)
      .catch((err: any) => setError(err?.message ?? 'Failed to load template import'))
  }, [jobId, job?.job_id, job?.status])

  useEffect(() => {
    if (!job?.job_id || ['succeeded', 'failed', 'cancelled', 'uncertain'].includes(job.status)) return
    const timer = window.setInterval(async () => {
      try {
        setJob(await fetchTemplateImport(job.job_id))
      } catch (err: any) {
        setError(err?.message ?? 'Failed to poll template import')
      }
    }, 3000)
    return () => window.clearInterval(timer)
  }, [job?.job_id, job?.status])

  const cancel = async () => {
    if (!job) return
    try { setJob({ ...job, status: (await cancelJob(job.job_id)).status as TemplateImportJob['status'] }) } catch (err: any) { setError(err?.message ?? 'Cancellation failed') }
  }

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    disabled: readOnly || uploading,
    multiple: false,
    accept: {
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
      'application/vnd.ms-excel': ['.xls'],
      'text/csv': ['.csv'],
    },
  })

  return (
    <Stack gap="lg">
      <Group gap="xs">
        <Text component={Link} to="/designer" size="sm" c="dimmed" style={{ textDecoration: 'none' }}>
          Designer
        </Text>
        <Text c="dimmed">/</Text>
        <Text component={Link} to="/designer/templates" size="sm" c="dimmed" style={{ textDecoration: 'none' }}>
          Template Library
        </Text>
        <Text c="dimmed">/</Text>
        <Title order={2}>Import Template</Title>
      </Group>

      {error && <Alert color="red" title="Error">{error}</Alert>}

      <Textarea
        label="Import instructions"
        description="Explain the program structure or how ambiguous columns should be interpreted."
        placeholder="For example: each numbered week is relative to the start of the template; 'heavy single' describes the bench prescription."
        value={instructions}
        onChange={(event) => setInstructions(event.currentTarget.value)}
        maxLength={4000}
        autosize
        minRows={2}
        disabled={readOnly || uploading}
      />

      <Paper
        {...getRootProps()}
        withBorder
        p="xl"
        radius="md"
        style={{
          cursor: readOnly ? 'not-allowed' : 'pointer',
          borderStyle: 'dashed',
          backgroundColor: isDragActive ? 'var(--mantine-color-blue-light)' : undefined,
          position: 'relative',
        }}
      >
        <LoadingOverlay visible={uploading || Boolean(job && !['succeeded', 'failed', 'cancelled', 'uncertain'].includes(job.status))} />
        <input {...getInputProps()} />
        <Group justify="center" gap="md" style={{ minHeight: 140 }}>
          <Upload size={24} />
          <Stack gap={4} align="center">
            <Text fw={500}>{isDragActive ? 'Drop file here' : 'Click or drag template spreadsheet here'}</Text>
            <Text size="sm" c="dimmed">Supports .xlsx, .xls, and .csv</Text>
          </Stack>
        </Group>
      </Paper>

      {job && (
        <Paper withBorder p="md" radius="md">
          <Stack gap="xs">
            <Text fw={500}>Status: {job.status}</Text>
            {!['succeeded', 'failed', 'cancelled', 'uncertain'].includes(job.status) && (
              <Text size="sm" c="dimmed">This import runs in the background. You can leave; the editable draft will appear in your Template Library when it finishes.</Text>
            )}
            {job.filename && <Text size="sm" c="dimmed">{job.filename}</Text>}
            {job.error && <Alert color="red">{job.error}</Alert>}
            {job.parse_notes && <Text size="sm">{job.parse_notes}</Text>}
            {job.warnings?.map((warning, index) => <Alert key={`${warning.type}-${index}`} color="yellow" title={warning.type.replace(/_/g, ' ').replace(/^\w/, ch => ch.toUpperCase())}>{warning.message}</Alert>)}
            {job && !['succeeded', 'failed', 'cancelled', 'uncertain'].includes(job.status) && <Button variant="default" onClick={cancel}>Cancel</Button>}
            {job.status === 'succeeded' && job.template_sk && (
              <Group>
                <Button onClick={() => navigate(templateEditRoute(job.template_sk!))}>
                  Review Draft
                </Button>
                <Button variant="default" onClick={() => navigate('/designer/templates')}>
                  Template Library
                </Button>
              </Group>
            )}
          </Stack>
        </Paper>
      )}
    </Stack>
  )
}
