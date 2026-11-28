import React from 'react'
import { Stack, Text, Badge, Button, Paper } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { ImportPending, ImportType } from '@powerlifting/types'
import { AmbiguityResolver } from './AmbiguityResolver'

interface Props {
  pendingImport: ImportPending | null
  classificationOverride: ImportType | null
  onOverride: (choice: ImportType) => void
  onNext: () => void
}

export const Step2_Classification: React.FC<Props> = ({
  pendingImport,
  classificationOverride,
  onOverride,
  onNext,
}) => {
  const { t } = useTranslation()
  if (!pendingImport) return null

  const classification = classificationOverride || pendingImport.classification
  const isAmbiguous =
    pendingImport.classification === 'ambiguous' && !classificationOverride

  if (isAmbiguous) {
    return (
      <Stack py="xl">
        <AmbiguityResolver selected={classificationOverride} onPick={onOverride} />
      </Stack>
    )
  }

  return (
    <Stack py="xl" align="center">
      <Paper withBorder p="lg" radius="md" style={{ width: '100%', maxWidth: 500 }}>
        <Stack align="center" gap="md">
          <Text size="lg" fw={500}>
            {classificationOverride ? t('imports.changedTitle') : t('imports.detectedTitle')}
          </Text>

          <Badge size="xl" color={classification === 'template' ? 'blue' : 'green'}>
            {classification === 'template' ? t('imports.templateBadge') : t('imports.sessionBadge')}
          </Badge>

          <Text size="sm" c="dimmed" ta="center">
            {classification === 'template' ? t('imports.templateHint') : t('imports.sessionHint')}
          </Text>

          {pendingImport.classification === 'ambiguous' && (
            <Button
              variant="subtle"
              size="xs"
              onClick={() => onOverride(classification === 'template' ? 'session_import' : 'template')}
            >
              {t('imports.switchType')}
            </Button>
          )}

          <Button onClick={onNext} fullWidth mt="md">
            {t('imports.continue')}
          </Button>
        </Stack>
      </Paper>
    </Stack>
  )
}
