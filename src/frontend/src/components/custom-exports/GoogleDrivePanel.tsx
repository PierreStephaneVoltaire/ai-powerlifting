import { useEffect, useState } from 'react'
import { Badge, Button, Group, Modal, Paper, Select, Stack, Text, TextInput } from '@mantine/core'
import { Link } from 'react-router'
import { FileText, Link as LinkIcon, LogOut, RefreshCw } from 'lucide-react'
import type { CustomExportDestination, GoogleDriveConnection } from '@powerlifting/types'
import { getGDrivePickerToken } from '@/api/customExports'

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

const WRITE_MODE_OPTIONS: Array<{ value: CustomExportDestination['write_mode']; label: string }> = [
  { value: 'sync_missing_weeks', label: 'Sync missing weeks' },
  { value: 'replace_sheet', label: 'Replace sheet' },
  { value: 'add_sheet', label: 'Add sheet' },
]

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
  const [pickerScriptLoaded, setPickerScriptLoaded] = useState(false)

  useEffect(() => {
    if (document.getElementById('gapi-script') || (window as unknown as { gapi?: unknown }).gapi) {
      setPickerScriptLoaded(true)
      return
    }
    const script = document.createElement('script')
    script.id = 'gapi-script'
    script.src = 'https://apis.google.com/js/api.js'
    script.async = true
    script.onload = () => setPickerScriptLoaded(true)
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
              provider: 'google_sheets',
              spreadsheet_id: id,
              spreadsheet_title: data.docs[0].name ?? id,
              spreadsheet_url: `https://docs.google.com/spreadsheets/d/${id}/edit`,
              write_mode: 'sync_missing_weeks',
              template_source_sheet: '',
              week_hashes: {},
              last_synced_at: '',
            })
          }
        })
        .build()
      builder.setVisible(true)
    } catch {
    }
  }

  return (
    <Paper withBorder p="md" className="if-card">
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap">
          <Group gap="xs">
            <LinkIcon size={18} />
            <Text fw={600}>Google Drive</Text>
          </Group>
        </Group>

        {connection?.status === 'connected' ? (
          <Stack gap="sm">
            <Group justify="space-between" align="center">
              <Badge color="teal" variant="filled" size="xs">
                Connected
              </Badge>
              <Button size="xs" variant="outline" color="red" leftSection={<LogOut size={14} />} loading={disconnecting} onClick={onDisconnect}>
                Disconnect
              </Button>
            </Group>
            <Text fz="sm" c="dimmed">Connected as {connection.email}</Text>
            {destination && (
              <Stack gap="sm">
                <Select
                  size="xs"
                  label="Write mode"
                  data={WRITE_MODE_OPTIONS}
                  value={destination.write_mode}
                  onChange={(val) => val && onDestinationChange({ ...destination, write_mode: val })}
                />
                <Group justify="space-between" wrap="wrap">
                  <Badge size="xs" variant="light" color="blue">
                    {Object.keys(destination.week_hashes).length} synced weeks
                  </Badge>
                  <Button
                    size="xs"
                    component={Link}
                    to={destination.spreadsheet_url}
                    target="_blank"
                    variant="light"
                    leftSection={<LinkIcon size={14} />}
                  >
                    Open spreadsheet
                  </Button>
                </Group>
                <Text fz="xs" c="dimmed">{destination.spreadsheet_title}</Text>
              </Stack>
            )}
            <Group gap="xs" wrap="wrap">
              <Button size="xs" variant="light" color="blue" leftSection={<LinkIcon size={14} />} onClick={handlePickSheet}>
                Pick existing Google Sheet
              </Button>
              <Button size="xs" variant="light" leftSection={<FileText size={14} />} onClick={() => setCreateSheetOpen(true)}>
                Create new Google Sheet
              </Button>
            </Group>
          </Stack>
        ) : (
          <Stack gap="sm">
            <Badge color="gray" variant="light" size="xs">
              Not connected
            </Badge>
            <Button size="sm" color="blue" leftSection={<RefreshCw size={14} />} loading={connecting} onClick={onConnect}>
              Connect Google Drive
            </Button>
          </Stack>
        )}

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

