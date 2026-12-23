import { useState } from 'react'
import { ActionIcon, Popover, Text, Tooltip } from '@mantine/core'
import { Info } from 'lucide-react'

interface WellnessMetricTooltipProps {
  label: string
  description: string
  testId?: string
}

export default function WellnessMetricTooltip({ label, description, testId }: WellnessMetricTooltipProps) {
  const [opened, setOpened] = useState(false)

  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      width={260}
      position="top"
      withArrow
      shadow="md"
    >
      <Popover.Target>
        <Tooltip
          label={description}
          multiline
          maw={260}
          openDelay={150}
          disabled={opened}
        >
          <ActionIcon
            variant="subtle"
            size="xs"
            color="gray"
            aria-label={`About ${label}`}
            aria-expanded={opened}
            onClick={() => setOpened((current) => !current)}
            data-testid={testId}
          >
            <Info size={13} />
          </ActionIcon>
        </Tooltip>
      </Popover.Target>
      <Popover.Dropdown>
        <Text size="xs" lh={1.45}>
          {description}
        </Text>
      </Popover.Dropdown>
    </Popover>
  )
}
