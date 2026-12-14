import { ActionIcon, Menu, Tooltip } from '@mantine/core'
import { Check, Circle, Minus, XCircle } from 'lucide-react'
import type { SetStatus } from '@powerlifting/types'

export const SET_STATUS_LABELS: Record<SetStatus, string> = {
  pending: 'Pending',
  completed: 'Completed',
  failed: 'Failed',
  skipped: 'Skipped',
}

const SET_STATUS_COLORS: Record<SetStatus, string> = {
  pending: 'gray',
  completed: 'green',
  failed: 'red',
  skipped: 'yellow',
}

function statusIcon(status: SetStatus, size: number) {
  if (status === 'completed') return <Check size={size} strokeWidth={3} />
  if (status === 'failed') return <XCircle size={size} />
  if (status === 'skipped') return <Minus size={size} strokeWidth={3} />
  return <Circle size={size} />
}

interface SetStatusCheckProps {
  status: SetStatus
  setNumber: number
  disabled?: boolean
  reasonLabel?: string
  onSelect: (status: SetStatus) => void
  onEditReasons: () => void
  testId?: string
}

export default function SetStatusCheck({
  status,
  setNumber,
  disabled = false,
  reasonLabel,
  onSelect,
  onEditReasons,
  testId,
}: SetStatusCheckProps) {
  const label = reasonLabel
    ? `Set ${setNumber}: ${SET_STATUS_LABELS[status]} - ${reasonLabel}`
    : `Set ${setNumber}: ${SET_STATUS_LABELS[status]}`

  if (status === 'pending') {
    return (
      <Tooltip label={label} openDelay={300}>
        <ActionIcon
          size={44}
          radius="xl"
          variant="transparent"
          className="if-set-check"
          data-status={status}
          disabled={disabled}
          aria-label={`Set ${setNumber} status: ${SET_STATUS_LABELS.pending}`}
          onClick={() => onSelect('completed')}
          data-testid={testId}
        >
          {statusIcon(status, 18)}
        </ActionIcon>
      </Tooltip>
    )
  }

  return (
    <Menu withinPortal position="bottom-end" shadow="md" width={200}>
      <Menu.Target>
        <Tooltip label={label} openDelay={300}>
          <ActionIcon
            size={44}
            radius="xl"
            variant="transparent"
            className="if-set-check"
            data-status={status}
            disabled={disabled}
            aria-label={label}
            data-testid={testId}
          >
            {statusIcon(status, 18)}
          </ActionIcon>
        </Tooltip>
      </Menu.Target>
      <Menu.Dropdown>
        {(Object.keys(SET_STATUS_LABELS) as SetStatus[]).map((option) => (
          <Menu.Item
            key={option}
            leftSection={statusIcon(option, 14)}
            color={SET_STATUS_COLORS[option]}
            onClick={() => onSelect(option)}
            styles={{ item: { minHeight: 44, paddingInline: 12 } }}
          >
            {SET_STATUS_LABELS[option]}
          </Menu.Item>
        ))}
        {status === 'failed' && (
          <>
            <Menu.Divider />
            <Menu.Item onClick={onEditReasons} styles={{ item: { minHeight: 44, paddingInline: 12 } }}>
              Edit reasons
            </Menu.Item>
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  )
}
