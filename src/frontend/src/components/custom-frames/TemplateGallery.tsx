import { Badge, Button, Group, Paper, SimpleGrid, Stack, Text } from '@mantine/core'
import { Copy, Sparkles } from 'lucide-react'
import type { CustomFrameTemplate, MetricSummary } from '@/api/customFrames'
import { formatTemplateName } from './labels'

interface TemplateGalleryProps {
  templates: CustomFrameTemplate[]
  savedMetrics: MetricSummary[]
  activeMetricId: string | null
  onForkTemplate: (template: CustomFrameTemplate) => void
  onSelectSaved: (metric: MetricSummary) => void
}

export function TemplateGallery({
  templates,
  savedMetrics,
  activeMetricId,
  onForkTemplate,
  onSelectSaved,
}: TemplateGalleryProps) {
  return (
    <Stack gap="md">
      <Paper withBorder p="md" className="if-card">
        <Group justify="space-between" mb="sm">
          <Group gap="xs">
            <Sparkles size={16} />
            <Text fw={600}>Starters</Text>
          </Group>
          <Badge variant="light" color="blue">{templates.length} starters</Badge>
        </Group>
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 5 }} spacing="sm">
          {templates.map((tpl) => (
            <Paper key={tpl.id} withBorder p="sm" radius="md" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
              <Stack gap={4}>
                <Group justify="space-between" wrap="nowrap">
                  <Text fw={600} fz="sm" lineClamp={1}>{tpl.name}</Text>
                  <Badge size="xs" variant="outline" color="gray">
                    {tpl.parameters.length} {tpl.parameters.length === 1 ? 'slider' : 'sliders'}
                  </Badge>
                </Group>
                <Text fz="xs" c="dimmed" lineClamp={3}>{tpl.description}</Text>
              </Stack>
              <Button
                size="xs"
                variant="light"
                leftSection={<Copy size={13} />}
                onClick={() => onForkTemplate(tpl)}
              >
                Use starter
              </Button>
            </Paper>
          ))}
        </SimpleGrid>
      </Paper>

      {savedMetrics.length > 0 && (
        <Paper withBorder p="md" className="if-card">
          <Group justify="space-between" mb="sm">
            <Text fw={600}>Your Metrics</Text>
            <Badge variant="light" color="teal">{savedMetrics.length} saved</Badge>
          </Group>
          <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="sm">
            {savedMetrics.map((metric) => {
              const selected = activeMetricId === metric.metric_id
              const starterName = formatTemplateName(metric.forked_from, templates)
              return (
                <Paper
                  key={metric.metric_id}
                  withBorder
                  p="sm"
                  radius="md"
                  style={{
                    cursor: 'pointer',
                    borderColor: selected ? 'var(--mantine-color-blue-5)' : undefined,
                  }}
                  onClick={() => onSelectSaved(metric)}
                >
                  <Group justify="space-between" mb={4}>
                    <Text fw={600} fz="sm" lineClamp={1}>{metric.name}</Text>
                    <Badge size="xs" color={selected ? 'blue' : 'gray'} variant="light">
                      v{metric.latest_version}
                    </Badge>
                  </Group>
                  <Text fz="xs" c="dimmed" lineClamp={2} mb={6}>
                    {metric.description || 'Custom training metric'}
                  </Text>
                  <Group gap={6}>
                    {starterName && (
                      <Badge size="xs" variant="outline" color="gray">Based on {starterName}</Badge>
                    )}
                    {metric.version_count > 1 && (
                      <Badge size="xs" variant="light" color="gray">{metric.version_count} versions</Badge>
                    )}
                  </Group>
                </Paper>
              )
            })}
          </SimpleGrid>
        </Paper>
      )}
    </Stack>
  )
}
