import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import {
  Alert,
  Badge,
  Button,
  Center,
  Group,
  Loader,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { Download, HardDrive, Save, Settings, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/auth/AuthProvider'
import type { CustomExportDefinition, CustomExportDestination, CustomExportFieldOption, CustomExportSpec, CustomExportVerdict, GoogleDriveConnection } from '@powerlifting/types'
import {
  connectGDrive,
  createGDriveSheet,
  deleteCustomExport,
  disconnectGDrive,
  getCustomExport,
  getCustomExportFields,
  getGDriveStatus,
  listCustomExports,
  previewCustomExport,
  runCustomExportDownload,
  runCustomExportSync,
  saveCustomExport,
  validateCustomExportTemplate,
} from '@/api/customExports'
import { DatasetSelector } from '@/components/custom-exports/DatasetSelector'
import { DecisionVerdictCard } from '@/components/custom-exports/DecisionVerdictCard'
import { GoogleDrivePanel } from '@/components/custom-exports/GoogleDrivePanel'
import { TemplateUploader } from '@/components/custom-exports/TemplateUploader'
import { VisualColumnMapper } from '@/components/custom-exports/VisualColumnMapper'

const DEFAULT_SPEC: CustomExportSpec = {
  version: 1,
  format: 'xlsx',
  datasets: { sessions: true, biometrics: false, supplements: false, logs: false, weight_log: false },
  layout: { mode: 'one_sheet_per_week', week_sheet_pattern: 'Week {week}' },
  protected_ranges: [],
  mappings: [],
  text_template: null,
}

interface DraftState {
  name: string
  spec: CustomExportSpec
}

function extractApiError(err: unknown): string {
  const axiosErr = err as { response?: { data?: { error?: string | { message?: string } } }; message?: string }
  const payload = axiosErr.response?.data?.error
  if (typeof payload === 'string') return payload
  if (payload && typeof payload === 'object' && typeof payload.message === 'string') return payload.message
  return axiosErr.message || 'Something went wrong. Please try again.'
}

function datasetPillLabel(key: string): string {
  const labels: Record<string, string> = {
    sessions: 'Sessions',
    biometrics: 'Biometrics / Wellness',
    supplements: 'Supplements',
    logs: 'Block & Diet Logs',
    weight_log: 'Weight Log',
  }
  return labels[key] ?? key
}

export default function CustomExportsPage() {
  const { t } = useTranslation()
  const { permissions } = useAuth()
  const [searchParams] = useSearchParams()
  const canWrite = permissions.includes('ai:use')

  const [loading, setLoading] = useState(true)
  const [savedExports, setSavedExports] = useState<CustomExportDefinition[]>([])
  const [fields, setFields] = useState<CustomExportFieldOption[]>([])
  const [draft, setDraft] = useState<DraftState>({ name: '', spec: DEFAULT_SPEC })
  const [destination, setDestination] = useState<CustomExportDestination | null>(null)
  const [templateFile, setTemplateFile] = useState<File | null>(null)
  const [instructions, setInstructions] = useState('')
  const [verdict, setVerdict] = useState<CustomExportVerdict | null>(null)
  const [verdictLoading, setVerdictLoading] = useState(false)
  const [preview, setPreview] = useState<{ sheets: Array<{ name: string; headers: string[][]; rows: string[][]; formula_cells: string[] }>; warnings: string[]; truncated: boolean } | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState<string | null>(null)
  const [connection, setConnection] = useState<GoogleDriveConnection | null>(null)
  const [connectionLoading, setConnectionLoading] = useState(false)
  const [gdriveAlert, setGdriveAlert] = useState<{ color: string; title: string; message: string } | null>(null)
  useEffect(() => {
    let active = true
    async function init() {
      setLoading(true)
      try {
        const [exportsList, fieldCatalog, conn] = await Promise.all([
          listCustomExports(),
          getCustomExportFields().catch(() => []),
          getGDriveStatus().catch(() => null),
        ])
        if (!active) return
        setSavedExports(exportsList)
        setFields(fieldCatalog)
        setConnection(conn)
      } catch {
        if (active) setSavedExports([])
      } finally {
        if (active) setLoading(false)
      }
    }
    void init()
    return () => { active = false }
  }, [])

  useEffect(() => {
    const gdrive = searchParams.get('gdrive')
    if (gdrive === 'connected') {
      setGdriveAlert({ color: 'teal', title: t('customExports.gdriveConnected'), message: 'Your Google Drive account is connected.' })
    } else if (gdrive === 'error') {
      setGdriveAlert({ color: 'red', title: t('customExports.gdriveError'), message: 'Could not connect to Google Drive. Try again.' })
    }
  }, [searchParams, t])

  const handleNewExport = useCallback(() => {
    setDraft({ name: '', spec: DEFAULT_SPEC })
    setDestination(null)
    setTemplateFile(null)
    setInstructions('')
    setVerdict(null)
    setPreview(null)
  }, [])

  const handleEditExport = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const record = await getCustomExport(id)
      setDraft({ name: record.name, spec: record.spec })
      setDestination(record.destination ?? null)
      setTemplateFile(null)
      setInstructions('')
      setVerdict(null)
      setPreview(null)
    } catch (err) {
      notifications.show({ title: t('common.error'), message: extractApiError(err), color: 'red' })
    } finally {
      setLoading(false)
    }
  }, [])

  const handleDeleteExport = useCallback(async (id: string) => {
    if (!window.confirm(t('customExports.deleteConfirm'))) return
    try {
      await deleteCustomExport(id)
      notifications.show({ title: t('customExports.exportDeleted'), message: 'Export deleted.', color: 'teal' })
      setSavedExports((prev) => prev.filter((item) => item.sk !== id))
    } catch (err) {
      notifications.show({ title: t('common.error'), message: extractApiError(err), color: 'red' })
    }
  }, [])

  const handleDownloadExport = useCallback(async (id: string) => {
    setRunning(id)
    try {
      await runCustomExportDownload({ id })
      notifications.show({ title: t('customExports.downloadStarted'), message: 'Your export file is downloading.', color: 'teal' })
    } catch (err) {
      notifications.show({ title: t('common.error'), message: extractApiError(err), color: 'red' })
    } finally {
      setRunning(null)
    }
  }, [])

  const handleSyncExport = useCallback(async (id: string) => {
    setRunning(id)
    try {
      const result = await runCustomExportSync({ id })
      notifications.show({
        title: t('customExports.synced'),
        message: `Wrote ${result.sheets} sheet${result.sheets !== 1 ? 's' : ''} (${result.rows} rows)` + (result.spreadsheetUrl ? ' to ' + result.spreadsheetUrl : ''),
        color: 'teal',
      })
    } catch (err) {
      notifications.show({ title: t('common.error'), message: extractApiError(err), color: 'red' })
    } finally {
      setRunning(null)
    }
  }, [])

  const handleValidate = useCallback(async () => {
    if (!templateFile) return
    setVerdictLoading(true)
    setVerdict(null)
    const formData = new FormData()
    formData.append('file', templateFile)
    formData.append('instructions', instructions)
    formData.append('datasets', JSON.stringify(draft.spec.datasets))
    formData.append('format', draft.spec.format)
    try {
      const result = await validateCustomExportTemplate(formData)
      setVerdict(result)
      if (result.valid && result.spec) {
        setDraft((prev) => ({ ...prev, spec: result.spec as CustomExportSpec }))
        notifications.show({ title: t('customExports.valid'), message: 'Template is valid.', color: 'teal' })
      } else {
        notifications.show({ title: t('customExports.needsChanges'), message: 'Fix the blockers above.', color: 'orange' })
      }
    } catch (err) {
      notifications.show({ title: t('common.error'), message: extractApiError(err), color: 'red' })
    } finally {
      setVerdictLoading(false)
    }
  }, [templateFile, instructions, draft.spec, t])

  const handleApplySpec = useCallback((spec: CustomExportSpec) => {
    setDraft((prev) => ({ ...prev, spec }))
  }, [])

  const handlePreview = useCallback(async () => {
    setPreviewLoading(true)
    setPreview(null)
    try {
      const result = await previewCustomExport({ spec: draft.spec })
      setPreview(result)
    } catch (err) {
      notifications.show({ title: t('common.error'), message: extractApiError(err), color: 'red' })
    } finally {
      setPreviewLoading(false)
    }
  }, [draft.spec, t])

  const handleSave = useCallback(async () => {
    if (!draft.name.trim() || !canWrite) return
    setSaving(true)
    try {
      const created = await saveCustomExport({ name: draft.name.trim(), spec: draft.spec, destination })
      notifications.show({ title: t('customExports.exportSaved'), message: created.name, color: 'teal' })
      setDraft({ name: '', spec: DEFAULT_SPEC })
      setDestination(null)
      setTemplateFile(null)
      setInstructions('')
      setVerdict(null)
      setPreview(null)
      const updated = await listCustomExports()
      setSavedExports(updated)
    } catch (err) {
      notifications.show({ title: t('common.error'), message: extractApiError(err), color: 'red' })
    } finally {
      setSaving(false)
    }
  }, [draft, canWrite, t])

  const handleConnect = useCallback(async () => {
    setConnectionLoading(true)
    try {
      const { authUrl } = await connectGDrive()
      window.location.href = authUrl
    } catch (err) {
      notifications.show({ title: t('common.error'), message: extractApiError(err), color: 'red' })
    } finally {
      setConnectionLoading(false)
    }
  }, [t])

  const handleDisconnect = useCallback(async () => {
    setConnectionLoading(true)
    try {
      await disconnectGDrive()
      setConnection(null)
      notifications.show({ title: 'Google Drive disconnected', message: 'Your Google Drive connection was revoked.', color: 'teal' })
    } catch (err) {
      notifications.show({ title: t('common.error'), message: extractApiError(err), color: 'red' })
    } finally {
      setConnectionLoading(false)
    }
  }, [t])

  if (loading) return <Center mih="20vh"><Loader aria-label="Loading custom exports" /></Center>

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap">
        <Stack gap={2}>
          <Group gap="xs">
            <HardDrive size={20} />
            <Title order={2}>{t('customExports.title')}</Title>
          </Group>
          <Text fz="sm" c="dimmed">
            Build AI-validated exports of your training data and sync them to your own Google Sheets.
          </Text>
        </Stack>
        <Group gap="xs">
          <Badge size="sm" variant={connection?.status === 'connected' ? 'light' : 'outline'} color={connection?.status === 'connected' ? 'teal' : 'gray'}>
            {connection?.status === 'connected' ? `Google Drive: ${connection.email || t('customExports.connected')}` : t('customExports.disconnected')}
          </Badge>
          <Button color="blue" leftSection={<Save size={14} />} onClick={handleNewExport}>
            {t('customExports.newExport')}
          </Button>
        </Group>
      </Group>

      {gdriveAlert && (
        <Alert color={gdriveAlert.color} variant="light" withCloseButton onClose={() => setGdriveAlert(null)} title={gdriveAlert.title}>
          <Text fz="xs">{gdriveAlert.message}</Text>
        </Alert>
      )}

      <Paper withBorder p="md" className="if-card">
        <Stack gap="md">
          <Group justify="space-between" wrap="wrap">
            <Stack gap={2}>
              <Text fw={600}>{t('customExports.savedExports')}</Text>
              <Text fz="xs" c="dimmed">{savedExports.length} saved export{savedExports.length !== 1 ? 's' : ''}</Text>
            </Stack>
          </Group>
          {savedExports.length === 0 ? (
            <Text fz="xs" c="dimmed">{t('customExports.noSavedExports')}</Text>
          ) : (
            <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm">
              {savedExports.map((record) => {
                const recordId = (record as unknown as { export_id?: string }).export_id || record.sk
                const drive = record.destination ? record.destination.provider === 'google_sheets' : false
                const syncedWeeks = record.destination ? Object.keys(record.destination.week_hashes ?? {}).length : 0
                const recordDatasets = (Object.keys(record.spec.datasets) as Array<keyof CustomExportSpec['datasets']>).filter((k) => record.spec.datasets[k])
                return (
                  <Paper key={recordId} withBorder p="sm" radius="md">
                    <Stack gap={6}>
                      <Group justify="space-between" wrap="nowrap">
                        <Text fw={500} fz="sm" lineClamp={1} title={record.name}>
                          {record.name}
                        </Text>
                        <Badge size="xs" variant="outline" color="blue">
                          {record.spec.format.toUpperCase()}
                        </Badge>
                      </Group>
                      <Group gap="xs" wrap="wrap">
                        {recordDatasets.map((key) => (
                          <Badge key={key} size="xs" variant="light" color="gray">
                            {datasetPillLabel(key)}
                          </Badge>
                        ))}
                      </Group>
                      <Group justify="space-between" wrap="wrap" gap="xs">
                        <Badge size="xs" variant={drive ? 'light' : 'outline'} color={drive ? 'teal' : 'gray'}>
                          {drive ? `${syncedWeeks} synced weeks` : 'Local'}
                        </Badge>
                        <Group gap={6}>
                          <Button size="xs" variant="light" leftSection={<Download size={12} />} loading={running === recordId} disabled={running === recordId} onClick={() => handleDownloadExport(recordId)}>
                            Download
                          </Button>
                          {drive && (
                            <Button size="xs" variant="light" leftSection={<HardDrive size={12} />} loading={running === recordId} disabled={running === recordId} onClick={() => handleSyncExport(recordId)}>
                              {t('customExports.syncToSheets')}
                            </Button>
                          )}
                          <Button size="xs" variant="outline" leftSection={<Settings size={12} />} onClick={() => handleEditExport(recordId)}>
                            {t('common.edit')}
                          </Button>
                          <Button size="xs" variant="outline" color="red" leftSection={<Trash2 size={12} />} onClick={() => handleDeleteExport(recordId)}>
                            {t('common.delete')}
                          </Button>
                        </Group>
                      </Group>
                    </Stack>
                  </Paper>
                )
              })}
            </SimpleGrid>
          )}
        </Stack>
      </Paper>

      <Paper withBorder p="md" className="if-card">
        <Stack gap="md">
          <Group justify="space-between" wrap="wrap" align="flex-end">
            <Stack gap={2}>
              <Text fw={600}>{t('customExports.designer')}</Text>
              <Text fz="xs" c="dimmed">{t('customExports.datasetsSection')}</Text>
            </Stack>
            <TextInput
              label="Export name"
              placeholder="e.g. Coach Peaking Plan v11"
              value={draft.name}
              onChange={(event) => setDraft((prev) => ({ ...prev, name: event.currentTarget.value }))}
              miw={280}
            />
          </Group>
          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
            <DatasetSelector
              datasets={draft.spec.datasets}
              onDatasetsChange={(next) => setDraft((prev) => ({ ...prev, spec: { ...prev.spec, datasets: next } }))}
              blockStart={null}
              blockEnd={null}
              onBlockRangeChange={() => {}}
            />
            <TemplateUploader
              file={templateFile}
              onFileChange={setTemplateFile}
              instructions={instructions}
              onInstructionsChange={setInstructions}
              validating={verdictLoading}
              onValidate={handleValidate}
            />
          </SimpleGrid>

          {verdict && (
            <DecisionVerdictCard
              verdict={verdict}
              spec={draft.spec}
              applying={false}
              onApplySpec={handleApplySpec}
            />
          )}

          <VisualColumnMapper
            datasets={draft.spec.datasets}
            fields={fields}
            layout={draft.spec.layout}
            mappings={draft.spec.mappings}
            onLayoutChange={(layout) => setDraft((prev) => ({ ...prev, spec: { ...prev.spec, layout } }))}
            onMappingsChange={(mappings) => setDraft((prev) => ({ ...prev, spec: { ...prev.spec, mappings } }))}
            preview={preview}
            previewLoading={previewLoading}
            onPreview={handlePreview}
          />

          <Group justify="space-between" wrap="wrap">
            <GoogleDrivePanel
              connection={connection}
              destination={destination}
              onDestinationChange={setDestination}
              connecting={connectionLoading}
              disconnecting={connectionLoading}
              onConnect={handleConnect}
              onDisconnect={handleDisconnect}
              onCreateSheet={async (title) => {
                const created = await createGDriveSheet({ title })
                setDestination({
                  provider: 'google_sheets',
                  spreadsheet_id: created.spreadsheetId,
                  spreadsheet_title: title,
                  spreadsheet_url: created.spreadsheetUrl,
                  write_mode: 'sync_missing_weeks',
                  template_source_sheet: '',
                  week_hashes: {},
                  last_synced_at: '',
                })
              }}
            />
            <Button color="teal" leftSection={<Save size={14} />} loading={saving} disabled={saving || !draft.name.trim() || !canWrite} onClick={handleSave}>
              {t('customExports.save')}
            </Button>
          </Group>
        </Stack>
      </Paper>
    </Stack>
  )
}

