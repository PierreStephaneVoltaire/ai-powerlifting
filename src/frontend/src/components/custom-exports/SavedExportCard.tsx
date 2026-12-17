import { Badge, Box, Button, Card, Group, SimpleGrid, Stack, Text } from '@mantine/core'
import { Download, HardDrive, Settings, Trash2 } from 'lucide-react'
import type { CustomExportDefinition, CustomExportSpec } from '@powerlifting/types'
import { DATASET_LABELS } from './labels'

interface SavedExportCardProps {
  record: CustomExportDefinition
  running: boolean
  onDownload: () => void
  onSync: () => void
  onEdit: () => void
  onDelete: () => void
}

export function SavedExportCard({ record, running, onDownload, onSync, onEdit, onDelete }: SavedExportCardProps) {
  const drive = record.destination ? record.destination.provider === 'google_sheets' : false
  const syncedWeeks = record.destination ? Object.keys(record.destination.week_hashes ?? {}).length : 0
  const syncedVideos = record.destination ? Object.keys(record.destination.video_links ?? {}).length : 0
  const datasets = (Object.keys(record.spec.datasets) as Array<keyof CustomExportSpec['datasets']>).filter(
    (key) => record.spec.datasets[key],
  )

  const actions = [
    <Button key="download" fullWidth size="xs" variant="light" leftSection={<Download size={13} />} loading={running} disabled={running} onClick={onDownload}>
      Download
    </Button>,
    ...(drive
      ? [
          <Button key="sync" fullWidth size="xs" variant="light" color="blue" leftSection={<HardDrive size={13} />} loading={running} disabled={running} onClick={onSync}>
            Sync
          </Button>,
        ]
      : []),
    <Button key="edit" fullWidth size="xs" variant="default" leftSection={<Settings size={13} />} onClick={onEdit}>
      Edit
    </Button>,
    <Button key="delete" fullWidth size="xs" variant="light" color="red" leftSection={<Trash2 size={13} />} onClick={onDelete}>
      Delete
    </Button>,
  ]

  return (
    <Card withBorder radius="md" padding="md" className="if-card" style={{ display: 'flex', height: '100%' }}>
      <Stack gap="sm" justify="space-between" w="100%">
        <Stack gap="xs">
          <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
            <Text fw={600} fz="sm" style={{ overflowWrap: 'anywhere' }}>
              {record.name}
            </Text>
            <Badge size="sm" variant="light" color="blue" style={{ flexShrink: 0 }}>
              {record.spec.format.toUpperCase()}
            </Badge>
          </Group>
          {datasets.length > 0 && (
            <Group gap={4} wrap="wrap">
              {datasets.map((key) => (
                <Badge key={key} size="xs" variant="light" color="gray">
                  {DATASET_LABELS[key]}
                </Badge>
              ))}
            </Group>
          )}
          {drive ? (
            <Badge size="xs" variant="light" color="teal" leftSection={<HardDrive size={11} />}>
              Google Sheets · {syncedWeeks} synced week{syncedWeeks === 1 ? '' : 's'}
            </Badge>
          ) : (
            <Badge size="xs" variant="outline" color="gray" leftSection={<HardDrive size={11} />}>
              Local only
            </Badge>
          )}
          {syncedVideos > 0 && (
            <Badge size="xs" variant="light" color="blue" leftSection={<HardDrive size={11} />}>
              {syncedVideos} synced video{syncedVideos === 1 ? '' : 's'}
            </Badge>
          )}
        </Stack>
        <Box style={{ borderTop: '0.5px solid var(--border-subtle)', paddingTop: 10 }}>
          <SimpleGrid cols={2} spacing="xs">
            {actions.map((action, index) => (
              <Box key={index} style={actions.length % 2 === 1 && index === actions.length - 1 ? { gridColumn: 'span 2' } : undefined}>
                {action}
              </Box>
            ))}
          </SimpleGrid>
        </Box>
      </Stack>
    </Card>
  )
}
