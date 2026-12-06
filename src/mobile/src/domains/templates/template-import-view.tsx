import type { TemplateImportJob } from '@powerlifting/types'
import { useCallback, useEffect, useRef, useState } from 'react'
import { router } from 'expo-router'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { fetchTemplateImport, templateImportJobActive, uploadTemplateImport } from './templates-api'
import {
  ActionButton,
  Badge,
  Banner,
  NumericField,
  SCREEN_RADIUS,
  SectionHeading,
  cardStyle,
} from './templates-ui'
import { cancelImportJob } from '../import/import-bridge'
function statusTone(status: TemplateImportJob['status']): 'neutral' | 'accent' | 'warning' | 'danger' | 'success' {
  if (status === 'succeeded') return 'success'
  if (status === 'failed' || status === 'uncertain') return 'danger'
  if (status === 'cancelled') return 'warning'
  return 'accent'
}

export function TemplateImportView({ jobId }: { jobId?: string }) {
  const colors = useThemeColors()
  const [instructions, setInstructions] = useState('')
  const [job, setJob] = useState<TemplateImportJob | null>(null)
  const [uploading, setUploading] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [file, setFile] = useState<{ uri: string; name: string } | null>(null)
  const [pickError, setPickError] = useState<string | null>(null)
  const activeRef = useRef(true)

  useEffect(() => () => {
    activeRef.current = false
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      if (!jobId) return
      try {
        const loaded = await fetchTemplateImport(jobId)
        if (!active) return
        setJob(loaded)
      } catch (err) {
        if (!active) return
        setError(err instanceof Error && err.message ? err.message : t('templates.importJobLoadFailed'))
      }
    })()
    return () => {
      active = false
    }
  }, [jobId])

  useEffect(() => {
    if (!jobId || !templateImportJobActive(job)) return
    let active = true
    const timer = setInterval(() => {
      void (async () => {
        try {
          const refreshed = await fetchTemplateImport(jobId)
          if (active && activeRef.current) setJob(refreshed)
        } catch {
          if (active && activeRef.current) setError(t('templates.importJobPollFailed'))
        }
      })()
    }, 3000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [jobId, job])

  const pickFile = useCallback(async () => {
    if (uploading || job) return
    setPickError(null)
    try {
      const { getDocumentAsync } = await import('expo-document-picker')
      const result = await getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'text/csv',
        ],
        copyToCacheDirectory: true,
      })
      if (result.canceled || !result.assets || result.assets.length === 0) return
      const asset = result.assets[0]
      setFile({ uri: asset.uri, name: asset.name })
    } catch {
      if (activeRef.current) setPickError(t('imports.chooseFailed'))
    }
  }, [job, uploading])

  const handleUpload = useCallback(async () => {
    if (!file || uploading) return
    setUploading(true)
    setError(null)
    try {
      const created = await uploadTemplateImport(file.uri, file.name, instructions)
      if (!activeRef.current) return
      setJob(created)
    } catch (err) {
      if (activeRef.current) {
        setError(err instanceof Error && err.message ? err.message : t('templates.importUploadFailed'))
        setUploading(false)
      }
    }
  }, [file, instructions, uploading])

  const handleCancel = useCallback(async () => {
    if (!job || cancelling) return
    setCancelling(true)
    try {
      const cancelled = await cancelImportJob(job.job_id)
      if (activeRef.current) setJob(current => (current ? { ...current, status: cancelled.status as TemplateImportJob['status'] } : current))
    } catch (err) {
      if (activeRef.current) {
        setError(err instanceof Error && err.message ? err.message : t('imports.cancelFailed'))
      }
    } finally {
      if (activeRef.current) setCancelling(false)
    }
  }, [cancelling, job])

  const active = templateImportJobActive(job)

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <ScrollView contentContainerStyle={styles.body} contentInsetAdjustmentBehavior="automatic">
        <View testID="template-import-view" style={styles.container}>
          <SectionHeading title={t('templates.importTitle')} testID="template-import-heading" />
          {error ? <Banner message={error} testID="template-import-error" /> : null}
          {pickError ? <Banner message={pickError} tone="warning" testID="template-import-pick-error" /> : null}

          <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="template-import-upload">
            <Text style={[styles.helper, { color: colors.textSecondary }]}>{t('templates.importInstructionsHint')}</Text>
            <NumericField
              label={t('templates.importInstructionsLabel')}
              value={instructions}
              onChange={value => setInstructions(value.slice(0, 4000))}
              testID="template-import-instructions"
              multiline
              numberOfLines={4}
              disabled={uploading || job != null}
            />
            <ActionButton
              label={file ? file.name : t('imports.chooseFile')}
              testID="template-import-choose"
              onPress={() => {
                void pickFile()
              }}
              disabled={uploading || job != null}
            />
            <ActionButton
              label={uploading ? t('common.saving') : t('templates.importButton')}
              testID="template-import-submit"
              prominent
              busy={uploading}
              disabled={!file || uploading || job != null}
              onPress={() => {
                void handleUpload()
              }}
            />
          </View>

          {job ? (
            <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="template-import-job">
              <View style={styles.jobHeader}>
                <SectionHeading title={t('templates.importJobTitle')} />
                <Badge label={job.status} tone={statusTone(job.status)} testID="template-import-status" />
              </View>
              <Text style={[styles.helper, { color: colors.textMuted }, tabularNums]}>Job: {job.job_id}</Text>
              {job.filename ? (
                <Text style={[styles.helper, { color: colors.textSecondary }]} numberOfLines={1}>
                  {job.filename}
                </Text>
              ) : null}
              {active ? (
                <Text style={[styles.helper, { color: colors.textSecondary }]}>{t('templates.importJobRunningHint')}</Text>
              ) : null}
              {job.error ? <Banner message={job.error} testID="template-import-job-error" /> : null}
              {job.parse_notes ? (
                <Text style={[styles.helper, { color: colors.textSecondary }]}>{job.parse_notes}</Text>
              ) : null}
              {job.warnings?.map((warning, index) => (
                <Banner
                  key={`${warning.type}-${index}`}
                  message={`${warning.type}: ${warning.message}`}
                  tone="warning"
                  testID={`template-import-warning-${index}`}
                />
              ))}
              {active ? (
                <ActionButton
                  label={t('common.stop')}
                  testID="template-import-cancel"
                  destructive
                  busy={cancelling}
                  disabled={cancelling}
                  onPress={() => {
                    void handleCancel()
                  }}
                />
              ) : null}
              {job.status === 'succeeded' && job.template_sk ? (
                <View style={styles.jobActions}>
                  <ActionButton
                    label={t('templates.reviewDraft')}
                    testID="template-import-review"
                    prominent
                    onPress={() =>
                      router.replace({ pathname: '/designer/templates/[sk]/edit', params: { sk: job.template_sk! } })
                    }
                  />
                  <ActionButton
                    label={t('templates.importDone')}
                    testID="template-import-library"
                    onPress={() => router.replace('/designer/templates')}
                  />
                </View>
              ) : null}
            </View>
          ) : null}

          <ActionButton label={t('templates.backToLibrary')} testID="template-import-back" onPress={() => router.back()} />
        </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  body: {
    padding: 16,
    paddingBottom: 40,
  },
  container: {
    gap: 14,
  },
  helper: {
    fontSize: 13,
    lineHeight: 18,
  },
  jobHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  jobActions: {
    gap: 8,
  },
})
