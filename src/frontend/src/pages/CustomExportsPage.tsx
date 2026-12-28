import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import {
  Alert,
  Badge,
  Button,
  Center,
  Divider,
  Group,
  Loader,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Tabs,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { Download, ExternalLink, HardDrive, Link2, Plus, Save } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/auth/AuthProvider'
import type {
  CustomExportDefinition,
  CustomExportDestination,
  CustomExportFieldOption,
  CustomExportSpec,
  CustomExportVerdict,
  GoogleDriveConnection,
} from '@powerlifting/types'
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
  updateCustomExport,
  validateCustomExportTemplate,
} from '@/api/customExports'
import { DatasetSelector } from '@/components/custom-exports/DatasetSelector'
import { DecisionVerdictCard } from '@/components/custom-exports/DecisionVerdictCard'
import { DestinationsPanel } from '@/components/custom-exports/DestinationsPanel'
import { SavedExportCard } from '@/components/custom-exports/SavedExportCard'
import { TemplateUploader } from '@/components/custom-exports/TemplateUploader'
import { VisualColumnMapper } from '@/components/custom-exports/VisualColumnMapper'
import { WRITE_MODE_LABELS } from '@/components/custom-exports/labels'

const DEFAULT_SPEC: CustomExportSpec = {
  version: 1,
  format: 'xlsx',
  datasets: { sessions: true, biometrics: false, supplements: false, logs: false, block_notes: false, diet_notes: false, weight_log: false },
  layout: { mode: 'one_sheet_per_week', week_sheet_pattern: 'Week {week}' },
  protected_ranges: [],
  mappings: [],
  text_template: null,
}

const FORMAT_OPTIONS: Array<{ value: CustomExportSpec['format']; label: string }> = [
  { value: 'xlsx', label: 'Excel workbook (.xlsx)' },
  { value: 'csv', label: 'CSV (.csv)' },
  { value: 'md', label: 'Markdown (.md)' },
  { value: 'txt', label: 'Plain text (.txt)' },
]

interface DraftState {
  name: string
  spec: CustomExportSpec
}

function extractApiError(err: unknown): string {
  const axiosErr = err as { response?: { data?: { error?: string | { message?: string } } }; message?: string }
  const payload = axiosErr.response?.data?.error
  const message = typeof payload === 'string' ? payload : payload && typeof payload === 'object' && typeof payload.message === 'string' ? payload.message : axiosErr.message
  if (message && /template inspection|customexportspec|sheet structure|export instructions/i.test(message)) return 'We could not safely read this workbook. Check that the file opens in Excel or Sheets, then try uploading it again.'
  if (message) return message
  return axiosErr.message || 'Something went wrong. Please try again.'
}

export default function CustomExportsPage() {
  const { t } = useTranslation()
  const { permissions } = useAuth()
  const [searchParams] = useSearchParams()
  const canWrite = permissions.includes('ai:use')

  const [tab, setTab] = useState<string | null>('saved')
  const [loading, setLoading] = useState(true)
  const [savedExports, setSavedExports] = useState<CustomExportDefinition[]>([])
  const [fields, setFields] = useState<CustomExportFieldOption[]>([])
  const [draft, setDraft] = useState<DraftState>({ name: '', spec: DEFAULT_SPEC })
  const [weekRange, setWeekRange] = useState<{ start: number | null; end: number | null }>({ start: null, end: null })
  const [destination, setDestination] = useState<CustomExportDestination | null>(null)
  const [editingExportId, setEditingExportId] = useState<string | null>(null)
  const [templateFile, setTemplateFile] = useState<File | null>(null)
  const [instructions, setInstructions] = useState('')
  const [verdict, setVerdict] = useState<CustomExportVerdict | null>(null)
  const [verdictLoading, setVerdictLoading] = useState(false)
  const [suggestedCount, setSuggestedCount] = useState(0)
  const [replaceExisting, setReplaceExisting] = useState(false)
  const [driveSaving, setDriveSaving] = useState(false)
  const [driveSettingsState, setDriveSettingsState] = useState<'saved' | 'error' | null>(null)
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

  const resetDraft = useCallback(() => {
    setDraft({ name: '', spec: DEFAULT_SPEC })
    setWeekRange({ start: null, end: null })
    setDestination(null)
    setEditingExportId(null)
    setTemplateFile(null)
    setInstructions('')
    setVerdict(null)
    setPreview(null)
    setSuggestedCount(0)
    setReplaceExisting(false)
    setDriveSettingsState(null)
  }, [])

  const handleNewExport = useCallback(() => {
    resetDraft()
    setTab('designer')
  }, [resetDraft])

  const handleEditExport = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const record = await getCustomExport(id)
      setDraft({ name: record.name, spec: record.spec })
      setDestination(record.destination ?? null)
      setEditingExportId(record.export_id || record.sk || id)
      setTemplateFile(null)
      setInstructions('')
      setVerdict(null)
      setPreview(null)
      setSuggestedCount(record.spec.mappings.length)
      setReplaceExisting(false)
      try {
        setPreview(await previewCustomExport({ id: record.export_id || record.sk || id, spec: { ...record.spec, replace_existing: false }, destination: record.destination ?? null }))
      } catch {
        setPreview(null)
      }
      setTab('designer')
    } catch (err) {
      notifications.show({ title: t('common.error'), message: extractApiError(err), color: 'red' })
    } finally {
      setLoading(false)
    }
  }, [t])

  const handleDeleteExport = useCallback(async (id: string) => {
    if (!window.confirm(t('customExports.deleteConfirm'))) return
    try {
      await deleteCustomExport(id)
      notifications.show({ title: t('customExports.exportDeleted'), message: 'Export deleted.', color: 'teal' })
      setSavedExports((prev) => prev.filter((item) => (item.export_id || item.sk) !== id))
    } catch (err) {
      notifications.show({ title: t('common.error'), message: extractApiError(err), color: 'red' })
    }
  }, [t])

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
  }, [t])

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
  }, [t])

  const handleValidate = useCallback(async () => {
    if (!templateFile) return
    setVerdictLoading(true)
    setVerdict(null)
    const formData = new FormData()
    formData.append('file', templateFile)
    formData.append('instructions', instructions)
    formData.append('datasets', JSON.stringify(draft.spec.datasets))
    formData.append('format', draft.spec.format)
    formData.append('spec', JSON.stringify(draft.spec))
    formData.append('template_expected', 'true')
    try {
      const result = await validateCustomExportTemplate(formData)
      setVerdict(result)
      if (result.valid && result.spec) {
        const suggestedSpec = { ...(result.spec as CustomExportSpec), replace_existing: false }
        setSuggestedCount(suggestedSpec.mappings.length)
        setDraft((prev) => ({ ...prev, spec: suggestedSpec }))
        try {
          const previewResult = await previewCustomExport({ id: editingExportId ?? undefined, spec: suggestedSpec, destination, templateFile })
          setPreview(previewResult)
        } catch {
          setPreview(null)
        }
        notifications.show({ title: t('customExports.valid'), message: 'Template is valid.', color: 'teal' })
      } else {
        notifications.show({ title: t('customExports.needsChanges'), message: 'Fix the blockers above.', color: 'orange' })
      }
    } catch (err) {
      notifications.show({ title: t('common.error'), message: extractApiError(err), color: 'red' })
    } finally {
      setVerdictLoading(false)
    }
  }, [templateFile, instructions, draft.spec, destination, editingExportId, t])

  const handleApplySpec = useCallback((spec: CustomExportSpec) => {
    setSuggestedCount(spec.mappings.length)
    setDraft((prev) => ({ ...prev, spec }))
  }, [])

  const handlePreview = useCallback(async () => {
    setPreviewLoading(true)
    setPreview(null)
    try {
      const result = await previewCustomExport({ id: editingExportId ?? undefined, spec: { ...draft.spec, replace_existing: replaceExisting }, destination, templateFile, replaceExisting })
      setPreview(result)
    } catch (err) {
      notifications.show({ title: t('common.error'), message: extractApiError(err), color: 'red' })
    } finally {
      setPreviewLoading(false)
    }
  }, [draft.spec, destination, editingExportId, templateFile, replaceExisting, t])

  const handleSave = useCallback(async () => {
    if (!draft.name.trim() || !canWrite) return
    setSaving(true)
    try {
      const payload = { name: draft.name.trim(), spec: { ...draft.spec, replace_existing: replaceExisting }, destination, templateFile }
      const created = editingExportId
        ? await updateCustomExport(editingExportId, payload)
        : await saveCustomExport(payload)
      notifications.show({ title: t('customExports.exportSaved'), message: created.name, color: 'teal' })
      setEditingExportId(null)
      resetDraft()
      const updated = await listCustomExports()
      setSavedExports(updated)
      setTab('saved')
    } catch (err) {
      notifications.show({ title: t('common.error'), message: extractApiError(err), color: 'red' })
    } finally {
      setSaving(false)
    }
  }, [draft, destination, templateFile, replaceExisting, editingExportId, canWrite, t, resetDraft])

  const handleSaveDriveSettings = useCallback(async () => {
    if (!canWrite) return
    setDriveSaving(true)
    setDriveSettingsState(null)
    try {
      const payload = { name: draft.name.trim() || 'Custom export', spec: { ...draft.spec, replace_existing: replaceExisting }, destination, templateFile }
      const record = editingExportId
        ? await updateCustomExport(editingExportId, payload)
        : await saveCustomExport(payload)
      const id = record.export_id || record.sk
      setEditingExportId(id)
      setDraft((prev) => ({ ...prev, name: record.name }))
      setDriveSettingsState('saved')
      setSavedExports(await listCustomExports())
    } catch {
      setDriveSettingsState('error')
    } finally {
      setDriveSaving(false)
    }
  }, [canWrite, draft, destination, templateFile, replaceExisting, editingExportId])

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

  const handleDraftDownload = useCallback(async () => {
    setRunning('draft')
    try {
      await runCustomExportDownload({ id: editingExportId ?? undefined, spec: draft.spec, destination, templateFile, replaceExisting })
      notifications.show({ title: t('customExports.downloadStarted'), message: 'Your export file is downloading.', color: 'teal' })
    } catch (err) {
      notifications.show({ title: t('common.error'), message: extractApiError(err), color: 'red' })
    } finally {
      setRunning(null)
    }
  }, [draft.spec, destination, templateFile, editingExportId, replaceExisting, t])

  const handleDraftSync = useCallback(async () => {
    if (!destination) return
    setRunning('draft')
    try {
      const result = await runCustomExportSync({ id: editingExportId ?? undefined, spec: draft.spec, destination, templateFile, replaceExisting })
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
  }, [draft.spec, destination, templateFile, editingExportId, replaceExisting, t])

  if (loading) return <Center mih="20vh"><Loader aria-label="Loading custom exports" /></Center>

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
        <Stack gap={4} miw={0}>
          <Title order={2}>{t('customExports.title')}</Title>
          <Text fz="sm" c="dimmed" maw={640}>
            Build AI-validated exports of your training data and sync them to destinations like Google Sheets, with more providers coming soon.
          </Text>
        </Stack>
        <Group gap="xs" wrap="wrap">
          <Badge
            size="sm"
            variant={connection?.status === 'connected' ? 'light' : 'outline'}
            color={connection?.status === 'connected' ? 'teal' : connection?.status === 'needs_reconnect' ? 'orange' : 'gray'}
            leftSection={<HardDrive size={12} />}
          >
            {connection?.status === 'connected'
              ? t('customExports.gdriveConnected')
              : connection?.status === 'needs_reconnect'
                ? 'Reconnect required'
                : t('customExports.disconnected')}
          </Badge>
          <Button leftSection={<Plus size={16} />} onClick={handleNewExport}>
            {t('customExports.newExport')}
          </Button>
        </Group>
      </Group>

      {gdriveAlert && (
        <Alert color={gdriveAlert.color} variant="light" withCloseButton onClose={() => setGdriveAlert(null)} title={gdriveAlert.title}>
          <Text fz="xs">{gdriveAlert.message}</Text>
        </Alert>
      )}

      <Tabs value={tab} onChange={setTab}>
        <Tabs.List>
          <Tabs.Tab value="saved">{t('customExports.tabSaved')}</Tabs.Tab>
          <Tabs.Tab value="designer">{t('customExports.designer')}</Tabs.Tab>
          <Tabs.Tab value="destinations">{t('customExports.destinations', { defaultValue: 'Destinations' })}</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="saved" pt="md">
          {savedExports.length === 0 ? (
            <Paper withBorder p="xl" radius="md" className="if-card">
              <Stack align="center" gap="xs" py="md">
                <HardDrive size={28} style={{ opacity: 0.5 }} />
                <Text fz="sm" c="dimmed">{t('customExports.noSavedExports')}</Text>
                <Button size="xs" variant="light" leftSection={<Plus size={14} />} onClick={handleNewExport}>
                  {t('customExports.newExport')}
                </Button>
              </Stack>
            </Paper>
          ) : (
            <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="md">
              {savedExports.map((record) => {
                const recordId = (record as unknown as { export_id?: string }).export_id || record.sk
                return (
                  <SavedExportCard
                    key={recordId}
                    record={record}
                    running={running === recordId}
                    onDownload={() => void handleDownloadExport(recordId)}
                    onSync={() => void handleSyncExport(recordId)}
                    onEdit={() => void handleEditExport(recordId)}
                    onDelete={() => void handleDeleteExport(recordId)}
                  />
                )
              })}
            </SimpleGrid>
          )}
        </Tabs.Panel>

        <Tabs.Panel value="designer" pt="md">
          <Stack gap="md">
            <Paper withBorder p="md" className="if-card">
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
                <TextInput
                  label="Export name"
                  placeholder="e.g. Coach Peaking Plan v11"
                  value={draft.name}
                  onChange={(event) => setDraft((prev) => ({ ...prev, name: event.currentTarget.value }))}
                />
                <Select
                  label="Output format"
                  data={FORMAT_OPTIONS}
                  value={draft.spec.format}
                  allowDeselect={false}
                  onChange={(val) => val && setDraft((prev) => ({ ...prev, spec: { ...prev.spec, format: val as CustomExportSpec['format'] } }))}
                />
              </SimpleGrid>
            </Paper>

            <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
              <DatasetSelector
                datasets={draft.spec.datasets}
                onDatasetsChange={(next) => setDraft((prev) => ({ ...prev, spec: { ...prev.spec, datasets: next } }))}
                blockStart={weekRange.start}
                blockEnd={weekRange.end}
                onBlockRangeChange={(start, end) => setWeekRange({ start, end })}
              />
              <TemplateUploader
                file={templateFile}
                onFileChange={setTemplateFile}
                instructions={instructions}
                onInstructionsChange={setInstructions}
                validating={verdictLoading}
                onValidate={() => void handleValidate()}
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
              onPreview={() => void handlePreview()}
              suggestedCount={suggestedCount}
              replaceExisting={replaceExisting}
              onReplaceExistingChange={setReplaceExisting}
            />

            <Paper withBorder p="md" className="if-card">
              <Stack gap="md">
                <Group justify="space-between" wrap="wrap" gap="sm">
                  <Group gap="xs" wrap="nowrap">
                    <HardDrive size={18} />
                    <Text fw={600}>Destination</Text>
                  </Group>
                  {connection?.status === 'connected' && (
                    <Badge size="sm" variant="light" color="teal">{t('customExports.connected')}</Badge>
                  )}
                </Group>
                {destination?.spreadsheet_id ? (
                  <Group justify="space-between" wrap="wrap" gap="sm">
                    <Stack gap={0} miw={0} style={{ flex: 1, minWidth: 200 }}>
                      <Text fz="sm" fw={500} style={{ overflowWrap: 'anywhere' }}>
                        {destination.spreadsheet_title}
                      </Text>
                      <Text fz="xs" c="dimmed">
                        {WRITE_MODE_LABELS[destination.write_mode]} · {Object.keys(destination.week_hashes).length} synced weeks
                      </Text>
                    </Stack>
                    <Button
                      size="xs"
                      component="a"
                      href={destination.spreadsheet_url}
                      target="_blank"
                      rel="noreferrer"
                      variant="light"
                      leftSection={<ExternalLink size={14} />}
                    >
                      Open spreadsheet
                    </Button>
                  </Group>
                ) : (
                  <Group justify="space-between" wrap="wrap" gap="sm">
                    <Text fz="sm" c="dimmed" style={{ flex: 1, minWidth: 200 }}>
                      No destination selected yet. Open Destinations to connect Google Drive and set your base folder.
                    </Text>
                    <Button size="xs" variant="light" leftSection={<Link2 size={14} />} onClick={() => setTab('destinations')}>
                      Open Destinations
                    </Button>
                  </Group>
                )}
                <Divider />
                <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
                  <Button
                    color="teal"
                    leftSection={<Save size={16} />}
                    loading={saving}
                    disabled={saving || !draft.name.trim() || !canWrite}
                    onClick={() => void handleSave()}
                  >
                    {t('customExports.save')}
                  </Button>
                  <Button
                    variant="default"
                    leftSection={<Download size={16} />}
                    loading={running === 'draft'}
                    disabled={running === 'draft'}
                    onClick={() => void handleDraftDownload()}
                  >
                    {t('customExports.download')}
                  </Button>
                  <Button
                    variant="light"
                    color="blue"
                    leftSection={<HardDrive size={16} />}
                    loading={running === 'draft'}
                    disabled={running === 'draft' || !destination?.spreadsheet_id || connection?.status !== 'connected'}
                    onClick={() => void handleDraftSync()}
                  >
                    {t('customExports.syncToSheets')}
                  </Button>
                </SimpleGrid>
              </Stack>
            </Paper>
          </Stack>
        </Tabs.Panel>

        <Tabs.Panel value="destinations" pt="md">
          <DestinationsPanel
            connection={connection}
            destination={destination}
            onDestinationChange={setDestination}
            connecting={connectionLoading}
            disconnecting={connectionLoading}
            onConnect={() => void handleConnect()}
            onDisconnect={() => void handleDisconnect()}
            onCreateSheet={async (title) => {
              const created = await createGDriveSheet({ title })
              setDestination((prev) => ({
                ...(prev ?? {}),
                provider: 'google_sheets',
                spreadsheet_id: created.spreadsheetId,
                spreadsheet_title: title,
                spreadsheet_url: created.spreadsheetUrl,
                write_mode: prev?.write_mode ?? 'sync_missing_weeks',
                template_source_sheet: prev?.template_source_sheet ?? '',
                week_hashes: {},
                last_synced_at: '',
              }))
            }}
            onSaveDriveSettings={() => void handleSaveDriveSettings()}
            savingDriveSettings={driveSaving}
            driveSettingsState={driveSettingsState}
          />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  )
}
