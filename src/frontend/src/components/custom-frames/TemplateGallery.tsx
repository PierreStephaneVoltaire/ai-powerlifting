import { Badge, Button, Group, Paper, SimpleGrid, Stack, Text } from '@mantine/core'
import { GitFork, Sparkles } from 'lucide-react'
import type { CustomFrameTemplate, MetricSummary } from '@/api/customFrames'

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
            <Text fw={600}>Built-in Formula Starters</Text>
          </Group>
          <Badge variant="light" color="blue">Tier 1 Lambda · Schema v1</Badge>
        </Group>
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 5 }} spacing="sm">
          {templates.map((tpl) => (
            <Paper key={tpl.id} withBorder p="sm" radius="md" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
              <Stack gap={4}>
                <Group justify="space-between" wrap="nowrap">
                  <Text fw={600} fz="sm" lineClamp={1}>{tpl.name}</Text>
                  <Badge size="xs" variant="outline" color="gray">{tpl.parameters.length} params</Badge>
                </Group>
                <Text fz="xs" c="dimmed" lineClamp={3}>{tpl.description}</Text>
              </Stack>
              <Button
                size="xs"
                variant="light"
                leftSection={<GitFork size={13} />}
                onClick={() => onForkTemplate(tpl)}
              >
                Fork starter
              </Button>
            </Paper>
          ))}
        </SimpleGrid>
      </Paper>

      {savedMetrics.length > 0 && (
        <Paper withBorder p="md" className="if-card">
          <Group justify="space-between" mb="sm">
            <Text fw={600}>Saved Custom Metrics</Text>
            <Badge variant="light" color="teal">{savedMetrics.length} saved</Badge>
          </Group>
          <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="sm">
            {savedMetrics.map((metric) => {
              const selected = activeMetricId === metric.metric_id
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
                      v{metric.latest_version} ({metric.version_count})
                    </Badge>
                  </Group>
                  <Text fz="xs" c="dimmed" lineClamp={2} mb={6}>
                    {metric.description || 'Custom analytics frame'}
                  </Text>
                  <Group gap={6}>
                    <Badge size="xs" variant="dot" color="violet">{metric.metric_id}</Badge>
                    {metric.forked_from && (
                      <Badge size="xs" variant="outline" color="gray">from {metric.forked_from}</Badge>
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
