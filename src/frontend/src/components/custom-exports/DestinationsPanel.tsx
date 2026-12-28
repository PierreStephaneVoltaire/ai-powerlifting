import { Badge, Group, Paper, SimpleGrid, Stack, Text } from '@mantine/core'
import { Folder, HardDrive, Mail, Truck } from 'lucide-react'
import type { CustomExportDestination, GoogleDriveConnection } from '@powerlifting/types'
import { GoogleDrivePanel } from './GoogleDrivePanel'

interface DestinationsPanelProps {
  connection: GoogleDriveConnection | null
  destination: CustomExportDestination | null
  onDestinationChange: (next: CustomExportDestination | null) => void
  connecting: boolean
  disconnecting: boolean
  onConnect: () => void
  onDisconnect: () => void
  onCreateSheet: (title: string) => void
  onSaveDriveSettings: () => void
  savingDriveSettings: boolean
  driveSettingsState: 'saved' | 'error' | null
}

export function DestinationsPanel({
  connection,
  destination,
  onDestinationChange,
  connecting,
  disconnecting,
  onConnect,
  onDisconnect,
  onCreateSheet,
  onSaveDriveSettings,
  savingDriveSettings,
  driveSettingsState,
}: DestinationsPanelProps) {
  return (
    <Stack gap="md">
      <Paper withBorder p="md" className="if-card">
        <Stack gap="md">
          <Group justify="space-between" wrap="wrap" gap="sm">
            <Group gap="xs" wrap="nowrap">
              <HardDrive size={18} />
              <Text fw={600}>Destinations</Text>
            </Group>
            <Badge size="sm" variant="outline" color="gray">
              Google Sheets
            </Badge>
          </Group>
          <Text fz="sm" c="dimmed">
            Choose where your exports land. Google Drive & Sheets is active; more providers coming soon.
          </Text>
          <GoogleDrivePanel
            connection={connection}
            destination={destination}
            onDestinationChange={onDestinationChange}
            connecting={connecting}
            disconnecting={disconnecting}
            onConnect={onConnect}
            onDisconnect={onDisconnect}
            onCreateSheet={onCreateSheet}
            onSaveDriveSettings={onSaveDriveSettings}
            savingDriveSettings={savingDriveSettings}
            driveSettingsState={driveSettingsState}
          />
        </Stack>
      </Paper>

      <Paper withBorder p="md" className="if-card">
        <Stack gap="sm">
          <Group justify="space-between" wrap="wrap" gap="sm">
            <Group gap="xs" wrap="nowrap">
              <Folder size={18} />
              <Text fw={600}>More destinations coming soon</Text>
            </Group>
            <Badge size="xs" variant="outline" color="gray">
              Coming soon
            </Badge>
          </Group>
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
            <Paper withBorder p="sm" radius="md">
              <Stack gap="xs" align="flex-start">
                <Group gap="xs" wrap="nowrap">
                  <Truck size={14} />
                  <Text fz="sm" fw={600}>Amazon S3</Text>
                </Group>
                <Text fz="xs" c="dimmed">
                  Export directly to an S3 bucket.
                </Text>
                <Badge size="xs" variant="outline" color="gray">
                  Coming soon
                </Badge>
              </Stack>
            </Paper>
            <Paper withBorder p="sm" radius="md">
              <Stack gap="xs" align="flex-start">
                <Group gap="xs" wrap="nowrap">
                  <Mail size={14} />
                  <Text fz="sm" fw={600}>Email</Text>
                </Group>
                <Text fz="xs" c="dimmed">
                  Deliver scheduled export attachments via email.
                </Text>
                <Badge size="xs" variant="outline" color="gray">
                  Coming soon
                </Badge>
              </Stack>
            </Paper>
          </SimpleGrid>
        </Stack>
      </Paper>
    </Stack>
  )
}
