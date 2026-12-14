import { useState } from 'react'
import { Box, Button, Group, Modal, Stack, Text } from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import { Plus } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useProgramStore } from '@/store/programStore'
import { useUiStore } from '@/store/uiStore'
import { getDayOfWeek } from '@/utils/dates'
import { sessionRoute } from '@/utils/sessionRoute'

interface AddSessionButtonProps {
  backTo?: string
  readOnly?: boolean
  block?: string
  testId?: string
}

export default function AddSessionButton({ backTo = '/sessions', readOnly = false, testId = 'session-add' }: AddSessionButtonProps) {
  const createSession = useProgramStore((state) => state.createSession)
  const pushToast = useUiStore((state) => state.pushToast)
  const navigate = useNavigate()
  const [opened, setOpened] = useState(false)
  const [date, setDate] = useState('')

  const handleCreate = async () => {
    if (!date || readOnly) {
      if (!date) pushToast({ message: 'Please select a date', type: 'error' })
      return
    }
    try {
      const created = await createSession({ date, day: getDayOfWeek(date), exercises: [] })
      const sessions = useProgramStore.getState().program?.sessions ?? []
      const index = created.id
        ? sessions.findIndex((session) => session.id === created.id)
        : sessions.reduce((found, session, position) => (session.date === created.date ? position : found), -1)
      pushToast({ message: 'Session created', type: 'success' })
      setOpened(false)
      setDate('')
      navigate(sessionRoute(created, index), { state: { backTo, backScrollY: window.scrollY } })
    } catch {
      pushToast({ message: 'Failed to create session', type: 'error' })
    }
  }

  return (
    <>
      <Button
        size="xs"
        leftSection={<Plus size={14} />}
        onClick={() => setOpened(true)}
        disabled={readOnly}
        data-testid={testId}
        style={{ minHeight: 36 }}
      >
        Add Session
      </Button>
      <Modal
        opened={opened}
        onClose={() => {
          setOpened(false)
          setDate('')
        }}
        title="Add Session"
        centered
      >
        <Stack gap="md">
          <Box>
            <Text size="sm" c="dimmed" mb={4}>Date</Text>
            <DatePickerInput
              value={date || null}
              valueFormat="YYYY-MM-DD"
              onChange={(value) => setDate(value || '')}
              disabled={readOnly}
              data-testid="session-create-date"
            />
          </Box>
          <Group justify="flex-end" gap="xs">
            <Button
              variant="default"
              onClick={() => {
                setOpened(false)
                setDate('')
              }}
            >
              Cancel
            </Button>
            <Button onClick={handleCreate} disabled={readOnly} data-testid="session-create-submit">
              Create Session
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  )
}
