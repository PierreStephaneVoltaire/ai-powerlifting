import React from 'react'
import { Card, Text, Group, Badge, Button, Stack } from '@mantine/core'
import { useNavigate } from 'react-router'
import type { TemplateListEntry } from '@powerlifting/types'
import { templateDetailRoute } from '../../utils/templateRoutes'

interface Props {
  template: TemplateListEntry
}

function weeksLabel(weeks: number): string {
  return `${weeks} ${weeks === 1 ? 'week' : 'weeks'}`
}

function daysPerWeekLabel(days: number): string {
  return `${days} ${days === 1 ? 'day' : 'days'}/week`
}

export const TemplateCard: React.FC<Props> = ({ template }) => {
  const navigate = useNavigate()

  return (
    <Card withBorder padding="lg" radius="md" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Group justify="space-between" mb="xs">
        <Text fw={500}>{template.name}</Text>
        <Group gap={6}>
          {template.published === false && <Badge color="yellow">Draft</Badge>}
          {template.archived && <Badge color="gray">Archived</Badge>}
        </Group>
      </Group>

      <Stack gap="xs" mb="md">
        <Text size="sm" c="dimmed">
          {weeksLabel(template.estimated_weeks)} • {daysPerWeekLabel(template.days_per_week)}
        </Text>
        <Text size="xs" c="dimmed">
          Created: {new Date(template.created_at).toLocaleDateString()}
        </Text>
        {template.author && (
          <Text size="xs" c="dimmed">
            Author: {template.author}
          </Text>
        )}
      </Stack>

      <Group grow mt="auto">
        <Button variant="light" onClick={() => navigate(templateDetailRoute(template.sk))}>
          View Detail
        </Button>
      </Group>
    </Card>
  )
}
