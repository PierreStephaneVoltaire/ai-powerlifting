import React, { useEffect, useRef, useState } from 'react'
import { Modal, Select, Button, Stack, Group } from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import { useTranslation } from 'react-i18next'
import { applyTemplate } from '../../api/client'
import { useProgramStore } from '../../store/programStore'
import { WEEK_START_DAYS, weekStartForBlock } from '../../utils/weekStart'
import type { WeekStartDay } from '@powerlifting/types'

interface Props {
  opened: boolean
  onClose: () => void
  sk: string
  onApply: (data: any) => Promise<void>
}

export const ApplyModal: React.FC<Props> = ({ opened, onClose, sk, onApply }) => {
  const { t } = useTranslation()
  const [target, setTarget] = useState<string>('new_block')
  const [startDate, setStartDate] = useState<string | null>(new Date().toISOString().split('T')[0])
  const [weekStartDay, setWeekStartDay] = useState<WeekStartDay>('Monday')
  const [loading, setLoading] = useState(false)
  const { program } = useProgramStore()
  const idempotencyKey = useRef('')

  useEffect(() => {
    if (opened) {
      setWeekStartDay(weekStartForBlock(program, 'current'))
      idempotencyKey.current = ''
    }
  }, [opened, program])

  const handleSubmit = async () => {
    setLoading(true)
    try {
      if (!program) throw new Error('Load the current program before applying a template')
      if (!idempotencyKey.current) idempotencyKey.current = globalThis.crypto.randomUUID()
      const res = await applyTemplate(sk, {
        target,
        start_date: startDate || undefined,
        week_start_day: weekStartDay
      })
      await onApply({ ...res, confirmKey: idempotencyKey.current })
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal opened={opened} onClose={onClose} title={t('templates.applyTitle')} size="md">
      <Stack gap="md">
        <Select 
          label={t('templates.applyWhere')}
          value={target}
          onChange={(v) => setTarget(v || 'new_block')}
          data={[
            { value: 'new_block', label: t('templates.strategyNewBlock') },
            { value: 'append', label: t('templates.strategyAppend') },
            { value: 'replace_incomplete', label: t('templates.strategyReplace') },
          ]}
        />

        <DatePickerInput 
          label={t('templates.startDate')}
          placeholder={t('templates.pickDate')}
          value={startDate} 
          onChange={setStartDate} 
        />

        <Select
          label={t('templates.weekStartDay')}
          value={weekStartDay} 
          onChange={(value) => value && setWeekStartDay(value as WeekStartDay)}
          data={WEEK_START_DAYS.map((day) => ({ value: day, label: day }))}
        />

        <Group justify="flex-end" mt="xl">
          <Button variant="subtle" onClick={onClose}>{t('common.cancel')}</Button>
          <Button onClick={handleSubmit} loading={loading}>{t('templates.applyButton')}</Button>
        </Group>
      </Stack>
    </Modal>
  )
}
