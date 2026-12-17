import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import * as WebBrowser from 'expo-web-browser'
import type {
  CustomExportDefinition,
  CustomExportDestination,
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
} from './api'

type ExportTab = 'saved' | 'designer' | 'destinations'
type DatasetKey = keyof CustomExportSpec['datasets']
type LayoutMode = CustomExportSpec['layout']['mode']
type WriteMode = CustomExportDestination['write_mode']
type ExportFormatOption = CustomExportSpec['format']

const DEFAULT_SPEC: CustomExportSpec = {
  version: 1,
  format: 'xlsx',
  datasets: { sessions: true, biometrics: false, supplements: false, logs: false, weight_log: false },
  layout: { mode: 'one_sheet_per_week', week_sheet_pattern: 'Week {week}' },
  protected_ranges: [],
  mappings: [],
  text_template: null,
}

const TABS: { key: ExportTab; labelKey: StringKey }[] = [
  { key: 'saved', labelKey: 'customExports.tabs.saved' },
  { key: 'designer', labelKey: 'customExports.tabs.designer' },
  { key: 'destinations', labelKey: 'customExports.tabs.destinations' },
]

const FORMATS: ExportFormatOption[] = ['xlsx', 'csv', 'md', 'txt']

const OPTIONAL_DATASETS: DatasetKey[] = ['biometrics', 'supplements', 'logs', 'weight_log']

const DATASET_LABEL_KEYS: Record<DatasetKey, StringKey> = {
  sessions: 'customExports.dataset.sessions',
  biometrics: 'customExports.dataset.biometrics',
  supplements: 'customExports.dataset.supplements',
  logs: 'customExports.dataset.logs',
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

function datasetsFor(spec: CustomExportSpec): DatasetKey[] {
  return (Object.keys(spec.datasets) as DatasetKey[]).filter((key) => spec.datasets[key])
}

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

  const [name, setName] = useState('')
  const [spec, setSpec] = useState<CustomExportSpec>(structuredClone(DEFAULT_SPEC))
  const [destination, setDestination] = useState<CustomExportDestination | null>(null)
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<CustomExportPreview | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)

  const [connection, setConnection] = useState<GoogleDriveConnection | null>(null)
  const [connectionLoading, setConnectionLoading] = useState(false)
  const [sheetTitle, setSheetTitle] = useState('')
  const [creatingSheet, setCreatingSheet] = useState(false)
  const [writeMode, setWriteMode] = useState<WriteMode>('sync_missing_weeks')
  const [syncVideos, setSyncVideos] = useState(false)
  const [driveBasePath, setDriveBasePath] = useState('')
  const [videoLinkMode, setVideoLinkMode] = useState<'file' | 'day_folder'>('file')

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
    setSyncVideos(destination?.sync_videos ?? false)
    setDriveBasePath(destination?.drive_base_path ?? '')
    setVideoLinkMode(destination?.video_link_mode ?? 'file')
  }, [destination])

  const refreshExports = useCallback(async () => {
    try {
      setSavedExports(await listCustomExports())
    } catch {
      setSavedExports([])
    }
  }, [])

  const handleDownload = async (record: CustomExportDefinition) => {
    if (runningId) return
    setRunningId(recordId(record))
    setErrorMessage(null)
    setNotice(null)
    try {
      const result = await runCustomExportDownload({ id: recordId(record) })
      setNotice(result.status === 'shared'
        ? t('exports.shared', { filename: result.filename })
        : t('exports.saved', { filename: result.filename }))
    } catch (error) {
      setErrorMessage(describeError(error))
    } finally {
      setRunningId(null)
    }
  }

  const handleSync = async (record: CustomExportDefinition) => {
    if (runningId) return
    setRunningId(recordId(record))
    setErrorMessage(null)
    setNotice(null)
    try {
      const result = await runCustomExportSync({ id: recordId(record) })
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
          spec,
          destination: destination ? { ...destination, sync_videos: syncVideos, drive_base_path: driveBasePath, video_link_mode: videoLinkMode } : null,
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
      await saveCustomExport({
        name: name.trim(),
        spec,
        destination: destination ? { ...destination, sync_videos: syncVideos, drive_base_path: driveBasePath, video_link_mode: videoLinkMode } : null,
      })
      setNotice(t('customExports.exportSaved'))
      setName('')
      setSpec(structuredClone(DEFAULT_SPEC))
      setDestination(null)
      setPreview(null)
      setWriteMode('sync_missing_weeks')
      setSyncVideos(false)
      setDriveBasePath('')
      setVideoLinkMode('file')
      await refreshExports()
      setTab('saved')
    } catch (error) {
      setErrorMessage(describeError(error))
    } finally {
      setSaving(false)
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
        drive_base_path: driveBasePath,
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
              const drive = record.destination?.provider === 'google_sheets'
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
                    {datasetsFor(record.spec).map((key) => (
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
                      label={runningId === id ? t('common.loading') : t('customExports.download')}
                      testID={`custom-exports-download-${id}`}
                      disabled={Boolean(runningId)}
                      onPress={() => { void handleDownload(record) }}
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
          <CardTitle>{t('customExports.tabs.designer')}</CardTitle>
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
            {OPTIONAL_DATASETS.map((key) => (
              <Chip
                key={key}
                label={t(DATASET_LABEL_KEYS[key])}
                active={spec.datasets[key]}
                testID={`custom-exports-dataset-${key}`}
                onPress={() => setSpec((previous) => ({
                  ...previous,
                  datasets: { ...previous.datasets, [key]: !previous.datasets[key] },
                }))}
              />
            ))}
          </Row>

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

          <Row>
            <LinkButton
              label={previewLoading ? t('common.loading') : t('customExports.preview')}
              testID="custom-exports-preview-trigger"
              disabled={previewLoading}
              onPress={() => { void handlePreview() }}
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
        <Card testID="custom-exports-preview">
          <CardTitle>{t('customExports.previewTitle')}</CardTitle>
          {preview.truncated ? <Muted>{t('customExports.previewTruncated')}</Muted> : null}
          {preview.warnings.length > 0 ? (
            <View style={styles.warnings}>
              <Text style={{ color: colors.statusSkipped, fontSize: 12, fontWeight: '700' }}>
                {t('customExports.previewWarnings')}
              </Text>
              {preview.warnings.map((warning, index) => (
                <Text key={`${warning}-${index}`} style={{ color: colors.statusSkipped, fontSize: 12 }}>
                  • {warning}
                </Text>
              ))}
            </View>
          ) : null}
          {preview.sheets.length === 0 ? (
            <Muted>{t('customExports.previewEmpty')}</Muted>
          ) : (
            preview.sheets.map((sheet) => (
              <View key={sheet.name} style={styles.previewSheet}>
                <Text style={[styles.sheetName, { color: colors.textPrimary }]}>{sheet.name}</Text>
                {sheet.headers.map((headerRow, index) => (
                  <Text
                    key={`header-${index}`}
                    style={[styles.previewLine, { color: colors.textSecondary, fontWeight: '700' }]}
                    numberOfLines={1}
                  >
                    {headerRow.join(' · ')}
                  </Text>
                ))}
                {sheet.rows.slice(0, 6).map((row, index) => (
                  <Text
                    key={`row-${index}`}
                    style={[styles.previewLine, { color: colors.textSecondary }, tabularNums]}
                    numberOfLines={1}
                  >
                    {row.join(' · ')}
                  </Text>
                ))}
              </View>
            ))
          )}
        </Card>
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

          {destination ? (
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
          <TextInput
            testID="custom-exports-input-drive-base-path"
            value={driveBasePath}
            onChangeText={setDriveBasePath}
            placeholder={t('customExports.video.basePathPlaceholder')}
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
          />
          <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>
            {t('customExports.video.linkModeLabel')}
          </Text>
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
  inputLabel: {
    width: 96,
    fontSize: 13,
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
  warnings: {
    gap: 2,
  },
  previewSheet: {
    gap: 2,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.25)',
  },
  sheetName: {
    fontSize: 13,
    fontWeight: '700',
  },
  previewLine: {
    fontSize: 11,
    lineHeight: 15,
  },
})