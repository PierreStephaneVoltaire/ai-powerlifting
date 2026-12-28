import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import * as WebBrowser from 'expo-web-browser'
import type {
  CustomExportDefinition,
  CustomExportDestination,
  CustomExportMapping,
  CustomExportPreview,
  CustomExportSpec,
  GoogleDriveConnection,
} from '@powerlifting/types'
import { t, type StringKey } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { Badge, Body, Card, CardTitle, Chip, LinkButton, Muted, Row } from '@/domains/analysis/ui'
import {
  connectGDrive,
  createGDriveSheet,
  deleteCustomExport,
  disconnectGDrive,
  getGDriveStatus,
  listCustomExports,
  previewCustomExport,
  runCustomExportDownload,
  runCustomExportSync,
  saveCustomExport,
  updateCustomExportDestination,
  validateCustomExportTemplate,
} from './api'
import {
  activeDatasetKeys,
  addMapping,
  applyVerdictSpec,
  buildDestinationPayload,
  DEFAULT_SPEC,
  driveSettingsFromDestination,
  needsOverwriteConfirmation,
  normalizeSpec,
  OPTIONAL_DATASET_KEYS,
  removeMapping,
  removeWeekSheet,
  setWeekSheet,
  summarizeValidationVerdict,
  toggleDataset,
  type DatasetKey,
  type HumanizedValidation,
  type UploadedTemplateFile,
  type VideoLinkMode,
  type WriteMode,
} from './model'
import { TemplateUploadSection } from './template-upload-section'
import { MappingsSection } from './mappings-section'
import { PreviewCard } from './preview-card'

type ExportTab = 'saved' | 'designer' | 'destinations'
type LayoutMode = CustomExportSpec['layout']['mode']
type ExportFormatOption = CustomExportSpec['format']

const TABS: { key: ExportTab; labelKey: StringKey }[] = [
  { key: 'saved', labelKey: 'customExports.tabs.saved' },
  { key: 'designer', labelKey: 'customExports.tabs.designer' },
  { key: 'destinations', labelKey: 'customExports.tabs.destinations' },
]

const FORMATS: ExportFormatOption[] = ['xlsx', 'csv', 'md', 'txt']

const DATASET_LABEL_KEYS: Record<DatasetKey, StringKey> = {
  sessions: 'customExports.dataset.sessions',
  biometrics: 'customExports.dataset.biometrics',
  supplements: 'customExports.dataset.supplements',
  logs: 'customExports.dataset.logs',
  block_notes: 'customExports.dataset.block_notes',
  diet_notes: 'customExports.dataset.diet_notes',
  weight_log: 'customExports.dataset.weight_log',
}

const LAYOUT_MODES: { key: LayoutMode; labelKey: StringKey }[] = [
  { key: 'one_sheet_per_week', labelKey: 'customExports.layoutOneSheetPerWeek' },
  { key: 'single_sheet', labelKey: 'customExports.layoutSingleSheet' },
]

const WRITE_MODES: { key: WriteMode; labelKey: StringKey }[] = [
  { key: 'replace_sheet', labelKey: 'customExports.drive.writeMode.replace_sheet' },
  { key: 'add_sheet', labelKey: 'customExports.drive.writeMode.add_sheet' },
  { key: 'sync_missing_weeks', labelKey: 'customExports.drive.writeMode.sync_missing_weeks' },
]

function recordId(record: CustomExportDefinition): string {
  return record.export_id || record.sk
}

function driveStatusTone(status: GoogleDriveConnection['status']): 'accent' | 'warning' | undefined {
  if (status === 'connected') return 'accent'
  if (status === 'needs_reconnect') return 'warning'
  return undefined
}

export function CustomExportsView() {
  const colors = useThemeColors()
  const { access, readOnly } = useEntry()
  const canWrite = !readOnly && Boolean(access?.permissions.includes('ai:use'))

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tab, setTab] = useState<ExportTab>('saved')
  const [savedExports, setSavedExports] = useState<CustomExportDefinition[]>([])
  const [runningId, setRunningId] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [spec, setSpec] = useState<CustomExportSpec>(normalizeSpec(DEFAULT_SPEC))
  const [destination, setDestination] = useState<CustomExportDestination | null>(null)
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<CustomExportPreview | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [replaceExisting, setReplaceExisting] = useState(false)

  const [templateFile, setTemplateFile] = useState<UploadedTemplateFile | null>(null)
  const [instructions, setInstructions] = useState('')
  const [validating, setValidating] = useState(false)
  const [validation, setValidation] = useState<HumanizedValidation | null>(null)

  const [connection, setConnection] = useState<GoogleDriveConnection | null>(null)
  const [connectionLoading, setConnectionLoading] = useState(false)
  const [sheetTitle, setSheetTitle] = useState('')
  const [creatingSheet, setCreatingSheet] = useState(false)
  const [writeMode, setWriteMode] = useState<WriteMode>('sync_missing_weeks')
  const [syncVideos, setSyncVideos] = useState(false)
  const [driveBasePath, setDriveBasePath] = useState('')
  const [videoLinkMode, setVideoLinkMode] = useState<VideoLinkMode>('file')
  const [savingDrive, setSavingDrive] = useState(false)
  const [driveNotice, setDriveNotice] = useState<string | null>(null)
  const [driveError, setDriveError] = useState<string | null>(null)

  const describeError = (error: unknown): string =>
    error instanceof Error && error.message ? error.message : t('common.error')

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      try {
        const [exportsList, status] = await Promise.all([
          listCustomExports(),
          getGDriveStatus().catch(() => null),
        ])
        if (!active) return
        setSavedExports(exportsList)
        setConnection(status)
      } catch (error) {
        if (active) setLoadError(error instanceof Error ? error.message : String(error))
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [])

  useEffect(() => {
    const next = driveSettingsFromDestination(destination)
    setWriteMode(next.write_mode)
    setSyncVideos(next.sync_videos)
    setDriveBasePath(next.drive_base_path)
    setVideoLinkMode(next.video_link_mode)
  }, [destination])

  const currentDestinationPayload = (forceCreate = false): CustomExportDestination | null =>
    buildDestinationPayload(
      destination,
      {
        write_mode: writeMode,
        sync_videos: syncVideos,
        drive_base_path: driveBasePath,
        video_link_mode: videoLinkMode,
      },
      forceCreate,
    )

  const refreshExports = useCallback(async () => {
    try {
      setSavedExports(await listCustomExports())
    } catch {
      setSavedExports([])
    }
  }, [])

  const resetDraft = () => {
    setEditingId(null)
    setName('')
    setSpec(normalizeSpec(DEFAULT_SPEC))
    setDestination(null)
    setPreview(null)
    setReplaceExisting(false)
    setTemplateFile(null)
    setInstructions('')
    setValidation(null)
    setWriteMode('sync_missing_weeks')
    setSyncVideos(false)
    setDriveBasePath('')
    setVideoLinkMode('file')
    setDriveNotice(null)
    setDriveError(null)
  }

  const loadForEdit = (record: CustomExportDefinition, targetTab: ExportTab = 'designer') => {
    setEditingId(recordId(record))
    setName(record.name)
    setSpec(normalizeSpec(record.spec))
    setDestination(record.destination ?? null)
    setReplaceExisting(false)
    setPreview(null)
    setValidation(null)
    setDriveNotice(null)
    setDriveError(null)
    setTab(targetTab)
  }

  const handlePickTemplate = async () => {
    setErrorMessage(null)
    try {
      const { getDocumentAsync } = await import('expo-document-picker')
      const result = await getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'text/csv',
        ],
        copyToCacheDirectory: true,
      })
      if (result.canceled || !result.assets || result.assets.length === 0) return
      const asset = result.assets[0]
      setTemplateFile({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType })
      setValidation(null)
    } catch {
      setErrorMessage(t('customExports.template.pickFailed'))
    }
  }

  const handleValidateTemplate = async () => {
    if (!templateFile || validating) return
    setValidating(true)
    setErrorMessage(null)
    setNotice(null)
    try {
      const verdict = await validateCustomExportTemplate({
        file: templateFile,
        instructions,
        datasets: spec.datasets,
        spec,
        format: spec.format,
      })
      const summary = summarizeValidationVerdict(verdict)
      setValidation(summary)
      if (verdict.spec) {
        const nextSpec = applyVerdictSpec(spec, verdict)
        setSpec(nextSpec)
        setReplaceExisting(false)
        setNotice(t('customExports.template.validated'))
        const result = await previewCustomExport({
          export_id: editingId ?? undefined,
          datasets: nextSpec.datasets,
          spec: nextSpec,
          destination: currentDestinationPayload(),
          templateFile,
          replace_existing: false,
        })
        setPreview(result)
      }
    } catch (error) {
      setErrorMessage(describeError(error))
    } finally {
      setValidating(false)
    }
  }

  const executeDownload = async (payload: {
    id?: string
    spec?: CustomExportSpec
    destination?: CustomExportDestination | null
    templateFile?: UploadedTemplateFile | null
    replace_existing: boolean
  }) => {
    const busyKey = payload.id || 'draft'
    if (runningId) return
    setRunningId(busyKey)
    setErrorMessage(null)
    setNotice(null)
    try {
      const result = await runCustomExportDownload(payload)
      setNotice(result.status === 'shared'
        ? t('exports.shared', { filename: result.filename })
        : t('exports.saved', { filename: result.filename }))
    } catch (error) {
      setErrorMessage(describeError(error))
    } finally {
      setRunningId(null)
    }
  }

  const confirmAndDownload = (payload: {
    id?: string
    spec?: CustomExportSpec
    destination?: CustomExportDestination | null
    templateFile?: UploadedTemplateFile | null
    replace_existing: boolean
  }, previewForCheck: CustomExportPreview | null) => {
    if (!needsOverwriteConfirmation(previewForCheck, payload.replace_existing)) {
      void executeDownload(payload)
      return
    }
    const count = previewForCheck?.would_overwrite ?? 0
    const message = count > 0
      ? t('customExports.replaceConfirmMessage', { count })
      : t('customExports.replaceConfirmFallback')
    Alert.alert(t('customExports.replaceConfirmTitle'), message, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('customExports.replaceAction'),
        style: 'destructive',
        onPress: () => { void executeDownload({ ...payload, replace_existing: true }) },
      },
    ])
  }

  const handleDownload = (record: CustomExportDefinition) => {
    void executeDownload({ id: recordId(record), replace_existing: false })
  }

  const handleSync = async (record: CustomExportDefinition) => {
    if (runningId) return
    setRunningId(recordId(record))
    setErrorMessage(null)
    setNotice(null)
    try {
      const result = await runCustomExportSync({
        id: recordId(record),
        replace_existing: false,
      })
      setNotice(t('customExports.synced', { sheets: result.sheets, rows: result.rows }))
      await refreshExports()
    } catch (error) {
      setErrorMessage(describeError(error))
    } finally {
      setRunningId(null)
    }
  }

  const handleDelete = async (record: CustomExportDefinition) => {
    setRunningId(recordId(record))
    setErrorMessage(null)
    setNotice(null)
    try {
      await deleteCustomExport(recordId(record))
      if (editingId === recordId(record)) resetDraft()
      setNotice(t('customExports.exportDeleted'))
      await refreshExports()
    } catch (error) {
      setErrorMessage(describeError(error))
    } finally {
      setRunningId(null)
    }
  }

  const confirmDelete = (record: CustomExportDefinition) => {
    Alert.alert(t('customExports.deleteConfirmTitle'), t('customExports.deleteConfirmMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: () => { void handleDelete(record) },
      },
    ])
  }

  const handlePreview = async () => {
    setPreviewLoading(true)
    setErrorMessage(null)
    try {
      setPreview(
        await previewCustomExport({
          export_id: editingId ?? undefined,
          datasets: spec.datasets,
          spec,
          destination: currentDestinationPayload(),
          templateFile,
          replace_existing: replaceExisting,
        }),
      )
    } catch (error) {
      setErrorMessage(describeError(error))
    } finally {
      setPreviewLoading(false)
    }
  }

  const handleSave = async () => {
    if (!name.trim() || saving || !canWrite) return
    setSaving(true)
    setErrorMessage(null)
    try {
      const saved = await saveCustomExport({
        id: editingId ?? undefined,
        name: name.trim(),
        spec: { ...spec, replace_existing: false },
        destination: currentDestinationPayload(),
        templateFile,
      })
      setNotice(editingId ? t('customExports.exportUpdated') : t('customExports.exportSaved'))
      setDestination(saved.destination ?? currentDestinationPayload())
      setEditingId(recordId(saved))
      await refreshExports()
      setTab('saved')
    } catch (error) {
      setErrorMessage(describeError(error))
    } finally {
      setSaving(false)
    }
  }

  const handleSaveDriveSettings = async () => {
    if (savingDrive) return
    const nextDestination = currentDestinationPayload(true)
    setDriveError(null)
    setDriveNotice(null)
    if (!editingId) {
      setDestination(nextDestination)
      setDriveNotice(t('customExports.video.settingsStaged'))
      return
    }
    setSavingDrive(true)
    try {
      const updated = await updateCustomExportDestination(editingId, {
        name: name.trim() || undefined,
        spec,
        destination: nextDestination,
        templateFile,
      })
      setDestination(updated.destination ?? nextDestination)
      setDriveNotice(t('customExports.video.settingsSaved'))
      await refreshExports()
    } catch (error) {
      setDriveError(describeError(error))
    } finally {
      setSavingDrive(false)
    }
  }

  const handleConnect = async () => {
    setConnectionLoading(true)
    setErrorMessage(null)
    try {
      const { authUrl } = await connectGDrive()
      await WebBrowser.openBrowserAsync(authUrl)
      setConnection(await getGDriveStatus().catch(() => null))
    } catch (error) {
      setErrorMessage(describeError(error))
    } finally {
      setConnectionLoading(false)
    }
  }

  const handleDisconnect = async () => {
    setConnectionLoading(true)
    setErrorMessage(null)
    try {
      await disconnectGDrive()
      setConnection(null)
    } catch (error) {
      setErrorMessage(describeError(error))
    } finally {
      setConnectionLoading(false)
    }
  }

  const handleCreateSheet = async () => {
    const title = sheetTitle.trim()
    if (!title || creatingSheet || connection?.status !== 'connected') return
    setCreatingSheet(true)
    setErrorMessage(null)
    try {
      const created = await createGDriveSheet({ title })
      setDestination({
        provider: 'google_sheets',
        spreadsheet_id: created.spreadsheetId,
        spreadsheet_title: title,
        spreadsheet_url: created.spreadsheetUrl,
        write_mode: writeMode,
        template_source_sheet: '',
        week_hashes: {},
        last_synced_at: '',
        sync_videos: syncVideos,
        drive_base_path: driveBasePath.trim(),
        video_link_mode: videoLinkMode,
      })
      setSheetTitle('')
      setNotice(t('customExports.drive.sheetCreated'))
    } catch (error) {
      setErrorMessage(describeError(error))
    } finally {
      setCreatingSheet(false)
    }
  }

  const applyWriteMode = (mode: WriteMode) => {
    setWriteMode(mode)
    setDestination((previous) => (previous ? { ...previous, write_mode: mode } : previous))
  }

  if (loading) {
    return (
      <View testID="custom-exports-loading" style={[styles.screen, styles.center, { backgroundColor: colors.bgBase }]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    )
  }

  return (
    <ScrollView
      testID="custom-exports-view"
      keyboardShouldPersistTaps="handled"
      style={[styles.screen, { backgroundColor: colors.bgBase }]}
      contentContainerStyle={styles.content}
    >
      <View style={styles.header}>
        <Body>{t('customExports.subtitle')}</Body>
      </View>

      {loadError ? (
        <Card testID="custom-exports-load-error">
          <Text style={{ color: colors.statusFailed, fontSize: 13 }}>{loadError}</Text>
        </Card>
      ) : null}

      {errorMessage ? (
        <Card testID="custom-exports-error">
          <Text style={{ color: colors.statusFailed, fontSize: 13 }}>{errorMessage}</Text>
        </Card>
      ) : null}

      {notice ? (
        <Card testID="custom-exports-notice">
          <Text style={{ color: colors.statusCompleted, fontSize: 13 }}>{notice}</Text>
        </Card>
      ) : null}

      <View style={[styles.tabs, { backgroundColor: colors.bgElevated }]} testID="custom-exports-tabs">
        {TABS.map((entry) => (
          <Pressable
            key={entry.key}
            accessibilityRole="button"
            accessibilityState={{ selected: tab === entry.key }}
            testID={`custom-exports-tab-${entry.key}`}
            onPress={() => setTab(entry.key)}
            style={[styles.tab, { backgroundColor: tab === entry.key ? colors.accent : 'transparent' }]}
          >
            <Text style={{ color: tab === entry.key ? colors.onAccent : colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
              {t(entry.labelKey)}
            </Text>
          </Pressable>
        ))}
      </View>

      {tab === 'saved' ? (
        <Card testID="custom-exports-saved">
          <View style={styles.rowBetween}>
            <CardTitle>{t('customExports.savedTitle')}</CardTitle>
            <Muted style={tabularNums}>{t('customExports.savedCount', { count: savedExports.length })}</Muted>
          </View>
          {savedExports.length === 0 ? (
            <Muted>{t('customExports.noSavedExports')}</Muted>
          ) : (
            savedExports.map((record) => {
              const drive = record.destination?.provider === 'google_sheets' && Boolean(record.destination.spreadsheet_id)
              const syncedWeeks = record.destination ? Object.keys(record.destination.week_hashes ?? {}).length : 0
              const id = recordId(record)
              return (
                <View key={id} style={styles.exportItem}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.exportName, { color: colors.textPrimary }]} numberOfLines={1}>
                      {record.name}
                    </Text>
                    <Badge label={record.spec.format.toUpperCase()} tone="accent" />
                  </View>
                  <Row>
                    {activeDatasetKeys(record.spec.datasets).map((key) => (
                      <Badge key={key} label={t(DATASET_LABEL_KEYS[key])} />
                    ))}
                  </Row>
                  <Row>
                    <Badge
                      label={drive ? t('customExports.syncedWeeks', { count: syncedWeeks }) : t('customExports.local')}
                      tone={drive ? 'accent' : undefined}
                    />
                    {record.destination?.spreadsheet_title ? (
                      <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 11 }}>
                        {record.destination.spreadsheet_title}
                      </Text>
                    ) : null}
                  </Row>
                  <Row>
                    <LinkButton
                      label={t('common.edit')}
                      testID={`custom-exports-edit-${id}`}
                      onPress={() => loadForEdit(record, 'designer')}
                    />
                    <LinkButton
                      label={runningId === id ? t('common.loading') : t('customExports.download')}
                      testID={`custom-exports-download-${id}`}
                      disabled={Boolean(runningId)}
                      onPress={() => handleDownload(record)}
                    />
                    {drive ? (
                      <LinkButton
                        label={runningId === id ? t('common.loading') : t('customExports.syncToSheets')}
                        testID={`custom-exports-sync-${id}`}
                        disabled={Boolean(runningId)}
                        onPress={() => { void handleSync(record) }}
                      />
                    ) : null}
                    <LinkButton
                      label={t('common.delete')}
                      testID={`custom-exports-delete-${id}`}
                      disabled={Boolean(runningId)}
                      onPress={() => confirmDelete(record)}
                    />
                  </Row>
                </View>
              )
            })
          )}
        </Card>
      ) : null}

      {tab === 'designer' ? (
        <Card testID="custom-exports-designer">
          <View style={styles.rowBetween}>
            <CardTitle>{t('customExports.tabs.designer')}</CardTitle>
            {editingId ? (
              <LinkButton
                label={t('customExports.newDraft')}
                testID="custom-exports-new-draft"
                onPress={resetDraft}
              />
            ) : null}
          </View>
          {editingId && name ? (
            <Muted>{t('customExports.editingExport', { name })}</Muted>
          ) : null}

          <View style={styles.inputRow}>
            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>{t('customExports.nameLabel')}</Text>
            <TextInput
              testID="custom-exports-input-name"
              value={name}
              onChangeText={setName}
              placeholder={t('customExports.namePlaceholder')}
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
            />
          </View>

          <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>{t('customExports.formatLabel')}</Text>
          <Row>
            {FORMATS.map((format) => (
              <Chip
                key={format}
                label={t(`customExports.format.${format}` as 'customExports.format.xlsx')}
                active={spec.format === format}
                testID={`custom-exports-format-${format}`}
                onPress={() => setSpec((previous) => ({ ...previous, format }))}
              />
            ))}
          </Row>

          <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>{t('customExports.datasetsLabel')}</Text>
          <Row>
            <Chip
              label={t('customExports.sessionsLocked')}
              active
              disabled
              testID="custom-exports-dataset-sessions"
            />
            {OPTIONAL_DATASET_KEYS.map((key) => (
              <Chip
                key={key}
                label={t(DATASET_LABEL_KEYS[key])}
                active={Boolean(spec.datasets[key])}
                testID={`custom-exports-dataset-${key}`}
                onPress={() => setSpec((previous) => ({
                  ...previous,
                  datasets: toggleDataset(previous.datasets, key),
                }))}
              />
            ))}
            {spec.datasets.logs ? (
              <Chip
                key="logs"
                label={t(DATASET_LABEL_KEYS.logs)}
                active={Boolean(spec.datasets.logs)}
                testID="custom-exports-dataset-logs"
                onPress={() => setSpec((previous) => ({
                  ...previous,
                  datasets: toggleDataset(previous.datasets, 'logs'),
                }))}
              />
            ) : null}
          </Row>

          <TemplateUploadSection
            templateFile={templateFile}
            instructions={instructions}
            validating={validating}
            disabled={!canWrite}
            validation={validation}
            onPickFile={() => { void handlePickTemplate() }}
            onRemoveFile={() => {
              setTemplateFile(null)
              setValidation(null)
            }}
            onChangeInstructions={setInstructions}
            onValidate={() => { void handleValidateTemplate() }}
          />

          <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>{t('customExports.layoutLabel')}</Text>
          <Row>
            {LAYOUT_MODES.map((mode) => (
              <Chip
                key={mode.key}
                label={t(mode.labelKey)}
                active={spec.layout.mode === mode.key}
                testID={`custom-exports-layout-${mode.key}`}
                onPress={() => setSpec((previous) => ({
                  ...previous,
                  layout: { ...previous.layout, mode: mode.key },
                }))}
              />
            ))}
          </Row>
          {spec.layout.mode === 'one_sheet_per_week' ? (
            <View style={styles.inputRow}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
                {t('customExports.weekPatternLabel')}
              </Text>
              <TextInput
                testID="custom-exports-input-week-pattern"
                value={spec.layout.week_sheet_pattern ?? ''}
                onChangeText={(value) => setSpec((previous) => ({
                  ...previous,
                  layout: { ...previous.layout, week_sheet_pattern: value },
                }))}
                placeholderTextColor={colors.textMuted}
                style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
              />
            </View>
          ) : null}

          <MappingsSection
            layout={spec.layout}
            mappings={spec.mappings}
            showLegacyLogs={Boolean(spec.datasets.logs)}
            onAddWeekSheet={(week, sheetName) => setSpec((previous) => ({
              ...previous,
              layout: setWeekSheet(previous.layout, week, sheetName),
            }))}
            onRemoveWeekSheet={(week) => setSpec((previous) => ({
              ...previous,
              layout: removeWeekSheet(previous.layout, week),
            }))}
            onAddMapping={(mapping: CustomExportMapping) => setSpec((previous) => ({
              ...previous,
              mappings: addMapping(previous.mappings, mapping),
            }))}
            onRemoveMapping={(index) => setSpec((previous) => ({
              ...previous,
              mappings: removeMapping(previous.mappings, index),
            }))}
          />

          <Row>
            <LinkButton
              label={previewLoading ? t('common.loading') : t('customExports.preview')}
              testID="custom-exports-preview-trigger"
              disabled={previewLoading}
              onPress={() => { void handlePreview() }}
            />
            <LinkButton
              label={runningId === 'draft' ? t('common.loading') : t('customExports.download')}
              testID="custom-exports-draft-download"
              disabled={Boolean(runningId)}
              onPress={() => confirmAndDownload({
                id: editingId ?? undefined,
                spec,
                destination: currentDestinationPayload(),
                templateFile,
                replace_existing: replaceExisting,
              }, preview)}
            />
            <LinkButton
              label={saving ? t('common.saving') : t('common.save')}
              testID="custom-exports-save"
              disabled={!canWrite || saving || !name.trim()}
              onPress={() => { void handleSave() }}
            />
          </Row>
        </Card>
      ) : null}

      {preview && tab === 'designer' ? (
        <PreviewCard
          preview={preview}
          replaceExisting={replaceExisting}
          onChangeReplaceExisting={setReplaceExisting}
        />
      ) : null}

      {tab === 'destinations' ? (
        <Card testID="custom-exports-destinations">
          <View style={styles.rowBetween}>
            <CardTitle>{t('customExports.drive.title')}</CardTitle>
            <Badge
              label={connection?.status === 'connected'
                ? t('customExports.drive.connected')
                : connection?.status === 'needs_reconnect'
                  ? t('customExports.drive.needsReconnect')
                  : t('customExports.drive.disconnected')}
              tone={driveStatusTone(connection?.status ?? 'disconnected')}
            />
          </View>
          {editingId && name ? (
            <Muted>{t('customExports.editingExport', { name })}</Muted>
          ) : (
            <Muted>{t('customExports.video.scopeHint')}</Muted>
          )}
          {connection?.status === 'connected' && connection.email ? (
            <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 11 }}>
              {connection.email}
            </Text>
          ) : (
            <Body>{t('customExports.drive.connectHint')}</Body>
          )}
          <Row>
            {connection?.status !== 'connected' ? (
              <LinkButton
                label={connectionLoading ? t('common.loading') : t('customExports.drive.connect')}
                testID="custom-exports-destinations-connect"
                disabled={connectionLoading}
                onPress={() => { void handleConnect() }}
              />
            ) : (
              <LinkButton
                label={connectionLoading ? t('common.loading') : t('customExports.drive.disconnect')}
                testID="custom-exports-destinations-disconnect"
                disabled={connectionLoading}
                onPress={() => { void handleDisconnect() }}
              />
            )}
          </Row>

          {destination?.spreadsheet_title ? (
            <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 11 }}>
              {t('customExports.destinationSet', { title: destination.spreadsheet_title })}
            </Text>
          ) : null}

          <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>
            {t('customExports.drive.sheetTitleLabel')}
          </Text>
          <TextInput
            testID="custom-exports-input-sheet-title"
            value={sheetTitle}
            onChangeText={setSheetTitle}
            placeholder={t('customExports.drive.sheetTitlePlaceholder')}
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
          />
          <Row>
            <LinkButton
              label={creatingSheet ? t('common.loading') : t('customExports.drive.createSheet')}
              testID="custom-exports-destinations-create-sheet"
              disabled={connection?.status !== 'connected' || creatingSheet || !sheetTitle.trim()}
              onPress={() => { void handleCreateSheet() }}
            />
          </Row>

          <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>
            {t('customExports.drive.writeModeLabel')}
          </Text>
          <Row>
            {WRITE_MODES.map((mode) => (
              <Chip
                key={mode.key}
                label={t(mode.labelKey)}
                active={writeMode === mode.key}
                testID={`custom-exports-write-mode-${mode.key}`}
                onPress={() => applyWriteMode(mode.key)}
              />
            ))}
          </Row>

          <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>
            {t('customExports.video.storageLabel')}
          </Text>
          <Row>
            <Chip
              label={t('customExports.video.syncVideos')}
              active={syncVideos}
              testID="custom-exports-video-sync"
              onPress={() => setSyncVideos((previous) => !previous)}
            />
          </Row>
          <Text style={[styles.inputLabelFull, { color: colors.textSecondary }]}>
            {t('customExports.video.basePathLabel')}
          </Text>
          <View style={styles.inputWithAction}>
            <TextInput
              testID="custom-exports-input-drive-base-path"
              value={driveBasePath}
              onChangeText={setDriveBasePath}
              placeholder={t('customExports.video.basePathPlaceholder')}
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
            />
            <LinkButton
              label={savingDrive ? t('common.saving') : t('customExports.video.saveSettings')}
              testID="custom-exports-save-drive-settings"
              disabled={savingDrive}
              onPress={() => { void handleSaveDriveSettings() }}
            />
          </View>
          {driveError ? (
            <Text testID="custom-exports-drive-error" style={{ color: colors.statusFailed, fontSize: 12 }}>
              {driveError}
            </Text>
          ) : null}
          {driveNotice ? (
            <Text testID="custom-exports-drive-notice" style={{ color: colors.statusCompleted, fontSize: 12 }}>
              {driveNotice}
            </Text>
          ) : null}
          <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>
            {t('customExports.video.linkModeLabel')}
          </Text>
          <Muted>{t('customExports.video.linkModeHint')}</Muted>
          <Row>
            <Chip
              key="video-link-file"
              label={t('customExports.video.linkMode.file')}
              active={videoLinkMode === 'file'}
              testID="custom-exports-video-link-file"
              onPress={() => setVideoLinkMode('file')}
            />
            <Chip
              key="video-link-day-folder"
              label={t('customExports.video.linkMode.day_folder')}
              active={videoLinkMode === 'day_folder'}
              testID="custom-exports-video-link-day-folder"
              onPress={() => setVideoLinkMode('day_folder')}
            />
          </Row>
        </Card>
      ) : null}

      {tab === 'destinations' ? (
        <Card testID="custom-exports-upcoming-destinations">
          <View style={styles.rowBetween}>
            <CardTitle>{t('customExports.upcomingDestinations.title')}</CardTitle>
            <Badge label={t('customExports.comingSoon')} tone="warning" />
          </View>
          <Row>
            <Badge label={t('customExports.upcomingDestinations.s3.title')} tone="warning" />
            <Text numberOfLines={2} style={{ color: colors.textMuted, fontSize: 11 }}>
              {t('customExports.upcomingDestinations.s3.desc')}
            </Text>
          </Row>
          <Row>
            <Badge label={t('customExports.upcomingDestinations.email.title')} tone="warning" />
            <Text numberOfLines={2} style={{ color: colors.textMuted, fontSize: 11 }}>
              {t('customExports.upcomingDestinations.email.desc')}
            </Text>
          </Row>
        </Card>
      ) : null}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: 16,
    gap: 12,
  },
  header: {
    gap: 2,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  tabs: {
    flexDirection: 'row',
    borderRadius: 12,
    padding: 3,
    gap: 3,
  },
  tab: {
    flex: 1,
    minHeight: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  inputWithAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inputLabel: {
    width: 96,
    fontSize: 13,
  },
  inputLabelFull: {
    fontSize: 12,
  },
  input: {
    flex: 1,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 15,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 6,
  },
  exportItem: {
    gap: 6,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.25)',
  },
  exportName: {
    fontSize: 14,
    fontWeight: '700',
    flexShrink: 1,
  },
})
