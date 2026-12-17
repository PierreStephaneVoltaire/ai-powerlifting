import { useEffect, useState } from 'react'
import { Badge, Button, Group, Modal, Paper, Select, Stack, Switch, Text, TextInput } from '@mantine/core'
import { ExternalLink, FileText, Folder, HardDrive, Link2, LogOut, RefreshCw, X } from 'lucide-react'
import type { CustomExportDestination, GoogleDriveConnection } from '@powerlifting/types'
import { getGDrivePickerToken } from '@/api/customExports'
import { WRITE_MODE_LABELS } from './labels'

interface GoogleDrivePanelProps {
  connection: GoogleDriveConnection | null
  destination: CustomExportDestination | null
  onDestinationChange: (next: CustomExportDestination | null) => void
  connecting: boolean
  disconnecting: boolean
  onConnect: () => void
  onDisconnect: () => void
  onCreateSheet: (title: string) => void
}

const WRITE_MODE_OPTIONS = (Object.keys(WRITE_MODE_LABELS) as Array<CustomExportDestination['write_mode']>).map(
  (value) => ({ value, label: WRITE_MODE_LABELS[value] }),
)

function emptyDestination(): CustomExportDestination {
  return {
    provider: 'google_sheets',
    spreadsheet_id: '',
    spreadsheet_title: '',
    spreadsheet_url: '',
    write_mode: 'sync_missing_weeks',
    template_source_sheet: '',
    week_hashes: {},
    last_synced_at: '',
  }
}

export function GoogleDrivePanel({
  connection,
  destination,
  onDestinationChange,
  connecting,
  disconnecting,
  onConnect,
  onDisconnect,
  onCreateSheet,
}: GoogleDrivePanelProps) {
  const [createSheetOpen, setCreateSheetOpen] = useState(false)
  const [sheetTitle, setSheetTitle] = useState('')

  useEffect(() => {
    if (document.getElementById('gapi-script') || (window as unknown as { gapi?: unknown }).gapi) {
      return
    }
    const script = document.createElement('script')
    script.id = 'gapi-script'
    script.src = 'https://apis.google.com/js/api.js'
    script.async = true
    document.head.appendChild(script)
  }, [])

  async function ensurePickerReady(): Promise<void> {
    const gapi = (window as unknown as { gapi?: { load: (modules: string, callback: (err?: unknown) => void) => void } }).gapi
    if (!gapi) throw new Error('Google API script failed to load')
    await new Promise<void>((resolve, reject) => {
      gapi.load('picker', (err?: unknown) => (err ? reject(err) : resolve()))
    })
  }

  async function handlePickSheet() {
    try {
      const token = await getGDrivePickerToken()
      await ensurePickerReady()
      const pickerNs = (window as unknown as { google?: { picker?: { Action: { PICKED: string }; Builder: new () => any; View: new (type: string) => any; ViewId: { SPREADSHEETS: string } } } }).google?.picker
      if (!pickerNs) throw new Error('Google Picker failed to load')
      const builder = new pickerNs.Builder()
        .addView(new pickerNs.View(pickerNs.ViewId.SPREADSHEETS))
        .setOAuthToken(token.access_token)
        .setDeveloperKey(token.developer_key)
        .setAppId(token.app_id)
        .setCallback((data: any) => {
          if (data.action === pickerNs.Action.PICKED && data.docs?.[0]?.id) {
            const id = data.docs[0].id
            onDestinationChange({
              ...(destination ?? emptyDestination()),
              provider: 'google_sheets',
              spreadsheet_id: id,
              spreadsheet_title: data.docs[0].name ?? id,
              spreadsheet_url: `https://docs.google.com/spreadsheets/d/${id}/edit`,
              write_mode: destination?.write_mode ?? 'sync_missing_weeks',
              template_source_sheet: destination?.template_source_sheet ?? '',
              week_hashes: destination?.spreadsheet_id === id ? (destination?.week_hashes ?? {}) : {},
              last_synced_at: destination?.spreadsheet_id === id ? (destination?.last_synced_at ?? '') : '',
            })
          }
        })
        .build()
      builder.setVisible(true)
    } catch {
    }
  }

  async function handlePickFolder() {
    try {
      const token = await getGDrivePickerToken()
      await ensurePickerReady()
      const pickerNs = (window as unknown as { google?: { picker?: { Action: { PICKED: string }; Builder: new () => any; View: new (type: string) => any; ViewId: { FOLDERS: string; SPREADSHEETS: string }; DocsView?: { prototype?: unknown; new (...args: unknown[]): { setSelectFolderEnabled: (enabled: boolean) => unknown } } } } }).google?.picker
      if (!pickerNs) throw new Error('Google Picker failed to load')
      let folderView: unknown
      if (pickerNs.DocsView) {
        folderView = new pickerNs.DocsView().setSelectFolderEnabled(true)
      } else {
        folderView = new pickerNs.View(pickerNs.ViewId.FOLDERS)
      }
      const builder = new pickerNs.Builder()
        .addView(folderView)
        .setOAuthToken(token.access_token)
        .setDeveloperKey(token.developer_key)
        .setAppId(token.app_id)
        .setCallback((data: any) => {
          if (data.action === pickerNs.Action.PICKED && data.docs?.[0]?.id) {
            const id = data.docs[0].id
            const base = destination ?? emptyDestination()
            onDestinationChange({
              ...base,
              drive_base_folder_id: id,
              drive_base_folder_name: data.docs[0].name ?? id,
              drive_base_folder_url: `https://drive.google.com/drive/folders/${id}`,
            })
          }
        })
        .build()
      builder.setVisible(true)
    } catch {
    }
  }

  const connected = connection?.status === 'connected'
  const needsReconnect = connection?.status === 'needs_reconnect'
  const syncedWeeks = destination ? Object.keys(destination.week_hashes).length : 0
  const videoLinksCount = destination ? Object.keys(destination.video_links ?? {}).length : 0
  const baseFolder = destination?.drive_base_folder_id
    ? {
        id: destination.drive_base_folder_id,
        name: destination.drive_base_folder_name ?? '',
        url: destination.drive_base_folder_url ?? '',
      }
    : null

  function updateDestination(updates: Partial<CustomExportDestination>) {
    onDestinationChange({ ...(destination ?? emptyDestination()), ...updates })
  }

  return (
    <Paper withBorder p="md" className="if-card">
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap" gap="sm">
          <Group gap="xs" wrap="nowrap">
            <HardDrive size={18} />
            <Text fw={600}>Google Drive</Text>
          </Group>
          <Badge size="sm" variant={connected ? 'light' : 'outline'} color={connected ? 'teal' : needsReconnect ? 'orange' : 'gray'}>
            {connected ? 'Connected' : needsReconnect ? 'Reconnect required' : 'Not connected'}
          </Badge>
        </Group>

        {connected && connection ? (
          <Stack gap="md">
            <Group justify="space-between" wrap="wrap" gap="sm">
              <Stack gap={0} miw={0} style={{ flex: 1, minWidth: 200 }}>
                <Text fz="sm" fw={500} style={{ overflowWrap: 'anywhere' }}>
                  {connection.email}
                </Text>
                <Text fz="xs" c="dimmed">
                  Connected Google account
                </Text>
              </Stack>
              <Button
                size="xs"
                variant="light"
                color="red"
                leftSection={<LogOut size={14} />}
                loading={disconnecting}
                onClick={onDisconnect}
              >
                Disconnect
              </Button>
            </Group>

            {destination?.spreadsheet_id ? (
              <Paper withBorder p="sm" radius="md">
                <Stack gap="sm">
                  <Group justify="space-between" wrap="wrap" gap="sm">
                    <Stack gap={0} miw={0} style={{ flex: 1, minWidth: 200 }}>
                      <Text fz="sm" fw={500} style={{ overflowWrap: 'anywhere' }}>
                        {destination.spreadsheet_title}
                      </Text>
                      <Text fz="xs" c="dimmed">
                        Destination spreadsheet
                      </Text>
                    </Stack>
                    <Badge size="sm" variant="light" color="blue">
                      {syncedWeeks} synced week{syncedWeeks === 1 ? '' : 's'}
                    </Badge>
                  </Group>
                  <Select
                    label="Write mode"
                    data={WRITE_MODE_OPTIONS}
                    value={destination.write_mode}
                    onChange={(val) => val && onDestinationChange({ ...destination, write_mode: val as CustomExportDestination['write_mode'] })}
                  />
                  <Group justify="space-between" wrap="wrap" gap="sm">
                    <Text fz="xs" c="dimmed">
                      {WRITE_MODE_LABELS[destination.write_mode]}
                    </Text>
                    <Button
                      size="xs"
                      component="a"
                      href={destination.spreadsheet_url}
                      target="_blank"
                      rel="noreferrer"
                      variant="light"
                      leftSection={<Link2 size={14} />}
                    >
                      Open spreadsheet
                    </Button>
                  </Group>
                </Stack>
              </Paper>
            ) : (
              <Text fz="sm" c="dimmed">
                No destination spreadsheet selected yet. Pick an existing Google Sheet or create a new one below.
              </Text>
            )}

            <Paper withBorder p="sm" radius="md">
              <Stack gap="sm">
                <Group justify="space-between" wrap="wrap" gap="sm">
                  <Text fw={500}>Base Drive folder</Text>
                  {baseFolder ? (
                    <Group gap="xs" wrap="wrap">
                      <Badge size="sm" variant="light" color="blue" leftSection={<Folder size={12} />} style={{ overflowWrap: 'anywhere' }}>
                        {baseFolder.name}
                      </Badge>
                      <Button
                        size="xs"
                        variant="outline"
                        color="red"
                        leftSection={<X size={12} />}
                        onClick={() => updateDestination({ drive_base_folder_id: undefined, drive_base_folder_name: undefined, drive_base_folder_url: undefined })}
                      >
                        Clear
                      </Button>
                      <Button
                        size="xs"
                        component="a"
                        href={baseFolder.url}
                        target="_blank"
                        rel="noreferrer"
                        variant="light"
                        leftSection={<ExternalLink size={12} />}
                      >
                        Open folder
                      </Button>
                    </Group>
                  ) : (
                    <Button variant="light" color="blue" leftSection={<Folder size={16} />} onClick={handlePickFolder}>
                      Pick base Drive folder
                    </Button>
                  )}
                </Group>
                <Text fz="xs" c="dimmed">
                  Base folder used for video storage and as the default prefix for base Drive paths.
                </Text>
              </Stack>
            </Paper>

            <Group gap="sm" wrap="wrap">
              <Button variant="light" color="blue" leftSection={<Link2 size={16} />} onClick={handlePickSheet}>
                Pick existing Google Sheet
              </Button>
              <Button variant="light" leftSection={<FileText size={16} />} onClick={() => setCreateSheetOpen(true)}>
                Create new Google Sheet
              </Button>
            </Group>
          </Stack>
        ) : (
          <Stack gap="sm" align="flex-start">
            <Text fz="sm" c="dimmed">
              Connect your Google account to sync exports straight into your own Google Sheets. Your data stays in a spreadsheet you own.
            </Text>
            <Button color="blue" leftSection={<RefreshCw size={16} />} loading={connecting} onClick={onConnect}>
              Connect Google Drive
            </Button>
          </Stack>
        )}

        <Paper withBorder p="sm" radius="md">
          <Stack gap="sm">
            <Group justify="space-between" wrap="wrap" gap="sm">
              <Text fw={500}>Video storage & links</Text>
              {videoLinksCount > 0 && (
                <Badge size="sm" variant="light" color="teal">
                  {videoLinksCount} synced video{videoLinksCount === 1 ? '' : 's'}
                </Badge>
              )}
            </Group>
            <Switch
              checked={Boolean(destination?.sync_videos)}
              onChange={(event) => updateDestination({ sync_videos: event.currentTarget.checked })}
              label="Upload exercise videos to Google Drive"
            />
            <Text fz="xs" c="dimmed">
              {`Videos are stored under <Base folder> / <Program> / Week {number} / <Day>.`}
            </Text>
            <TextInput
              label="Base Drive path or folder URL"
              value={destination?.drive_base_path ?? ''}
              placeholder="https://drive.google.com/drive/folders/... or /My Drive/Coaching"
              onChange={(e) => updateDestination({ drive_base_path: e.currentTarget.value })}
            />
            <Text fz="xs" c="dimmed">
              Used when generating video links in downloaded files (.xlsx/.csv/.md/.txt) before syncing.
            </Text>
            <Select
              label="Video link target"
              data={[
                { value: 'file', label: 'Direct video file link' },
                { value: 'day_folder', label: 'Day folder link' },
              ]}
              value={destination?.video_link_mode ?? 'file'}
              onChange={(val) => val && updateDestination({ video_link_mode: val as 'file' | 'day_folder' })}
            />
          </Stack>
        </Paper>

        <Modal
          opened={createSheetOpen}
          onClose={() => setCreateSheetOpen(false)}
          title="Create new Google Sheet"
          size="md"
        >
          <Stack gap="md">
            <TextInput
              label="Sheet title"
              value={sheetTitle}
              onChange={(e) => setSheetTitle(e.currentTarget.value)}
              placeholder="Peaking Plan v11"
            />
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setCreateSheetOpen(false)}>
                Cancel
              </Button>
              <Button color="teal" disabled={!sheetTitle.trim()} onClick={() => { onCreateSheet(sheetTitle.trim()); setSheetTitle(''); setCreateSheetOpen(false) }}>
                Create
              </Button>
            </Group>
          </Stack>
        </Modal>
      </Stack>
    </Paper>
  )
}
