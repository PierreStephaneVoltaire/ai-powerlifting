import { Accordion, Alert, Badge, Code, Drawer, Group, Stack, Table, Text } from '@mantine/core'
import { Database, ShieldCheck } from 'lucide-react'
import type { SemanticSchemaDoc } from '@/api/customFrames'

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
          <Text fw={600}>Semantic Layer Contract ({schema?.schema_version ?? 'v1'})</Text>
        </Group>
      }
    >
      <Stack gap="md">
        <Alert color="blue" variant="light" icon={<ShieldCheck size={16} />} title="Sandbox & Execution Boundary">
          <Text fz="xs">
            Custom frames run outside Kubernetes in a zero-privilege AWS Lambda microVM (15s timeout, 512 MB cap, 512 KB output cap)
            with only approved data libraries (<Code>polars</Code>, <Code>numpy</Code>, <Code>scipy.stats</Code>, <Code>math</Code>, <Code>statistics</Code>).
            Access your authorized slice via <Code>frames["sets"].to_dicts()</Code> inside <Code>def compute(frames, params):</Code>.
          </Text>
        </Alert>

        <Group gap="xs">
          <Badge variant="light" color="teal">schema_version: {schema?.schema_version ?? 'v1'}</Badge>
          <Badge variant="light" color="gray">max rows/table: {(schema?.max_rows_per_table ?? 25000).toLocaleString()}</Badge>
        </Group>

        <Accordion variant="separated" multiple defaultValue={['sets', 'weekly_loads']}>
          {tableEntries.map(([tableName, columns]) => (
            <Accordion.Item key={tableName} value={tableName}>
              <Accordion.Control>
                <Group justify="space-between" pr="xs">
                  <Code fw={600}>{tableName}</Code>
                  <Badge size="xs" variant="light">{columns.length} columns</Badge>
                </Group>
              </Accordion.Control>
              <Accordion.Panel>
                <Table striped highlightOnHover fz="xs">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Column</Table.Th>
                      <Table.Th>Type</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {columns.map((col) => (
                      <Table.Tr key={col.name}>
                        <Table.Td><Code>{col.name}</Code></Table.Td>
                        <Table.Td><Badge size="xs" variant="outline" color="gray">{col.type}</Badge></Table.Td>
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
