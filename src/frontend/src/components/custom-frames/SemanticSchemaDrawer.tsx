import { Accordion, Alert, Badge, Drawer, Group, Stack, Table, Text } from '@mantine/core'
import { Database, ShieldCheck } from 'lucide-react'
import type { SemanticSchemaDoc } from '@/api/customFrames'
import { formatFieldName, formatTableName, formatValueType } from './labels'

interface SemanticSchemaDrawerProps {
  opened: boolean
  onClose: () => void
  schema: SemanticSchemaDoc | null
}

export function SemanticSchemaDrawer({ opened, onClose, schema }: SemanticSchemaDrawerProps) {
  const tableEntries = schema ? Object.entries(schema.tables) : []

  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      position="right"
      size="lg"
      title={
        <Group gap="xs">
          <Database size={18} />
          <Text fw={600}>Available Training Data</Text>
        </Group>
      }
    >
      <Stack gap="md">
        <Alert color="blue" variant="light" icon={<ShieldCheck size={16} />} title="What you can measure">
          <Text fz="xs">
            Build custom metrics directly from your logged training data using the dropdowns and sliders
            in the Formula Builder — no coding required.
          </Text>
        </Alert>

        <Accordion variant="separated" multiple defaultValue={['sets', 'weekly_loads']}>
          {tableEntries.map(([tableName, columns]) => (
            <Accordion.Item key={tableName} value={tableName}>
              <Accordion.Control>
                <Group justify="space-between" pr="xs">
                  <Text fw={600} fz="sm">{formatTableName(tableName)}</Text>
                  <Badge size="xs" variant="light">{columns.length} fields</Badge>
                </Group>
              </Accordion.Control>
              <Accordion.Panel>
                <Table striped highlightOnHover fz="xs">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Field</Table.Th>
                      <Table.Th>Format</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {columns.map((col) => (
                      <Table.Tr key={col.name}>
                        <Table.Td>{formatFieldName(col.name)}</Table.Td>
                        <Table.Td><Badge size="xs" variant="outline" color="gray">{formatValueType(col.type)}</Badge></Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Accordion.Panel>
            </Accordion.Item>
          ))}
        </Accordion>
      </Stack>
    </Drawer>
  )
}
