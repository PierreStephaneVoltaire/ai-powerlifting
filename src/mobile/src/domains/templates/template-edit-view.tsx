import { useEffect, useRef, useState } from 'react'
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import * as Crypto from 'expo-crypto'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { ApiError } from '@/api/http'
import { fetchTemplate, updateTemplate } from './templates-api'
import {
  ActionButton,
  Banner,
  ErrorBlock,
  LoadingBlock,
  NumericField,
  SCREEN_RADIUS,
  SectionHeading,
  TextField,
  cardStyle,
} from './templates-ui'
import { normalizeTemplateForSave, type TemplateWithPlan } from './templates-model'
import { TemplatePhasesEditor } from './template-phases-editor'
import { TemplateSessionsEditor } from './template-sessions-editor'

export function TemplateEditView({ sk }: { sk?: string }) {
  const colors = useThemeColors()
  const [template, setTemplate] = useState<TemplateWithPlan | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [hasChanges, setHasChanges] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const activeRef = useRef(true)

  useEffect(() => () => {
    activeRef.current = false
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      if (!sk) {
        setLoading(false)
        setTemplate(null)
        setLoadError(t('templates.missingKey'))
        return
      }
      setLoading(true)
      setLoadError(null)
      try {
        const loaded = await fetchTemplate(sk)
        if (!active) return
        setTemplate(loaded)
        setHasChanges(false)
      } catch (err) {
        if (!active) return
        setTemplate(null)
        setLoadError(
          err instanceof ApiError && err.status === 404 ? t('templates.notFound') : t('templates.loadError'),
        )
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [sk])

  const patch = (update: (current: TemplateWithPlan) => TemplateWithPlan) => {
    setTemplate(current => (current ? update(current) : current))
    setHasChanges(true)
  }

  const handleSave = async () => {
    if (!sk || !template || saving || template.is_owner !== true) return
    if (!template.meta.name.trim()) {
      setError(t('templates.nameRequired'))
      return
    }
    setSaving(true)
    setError(null)
    try {
      const normalized = normalizeTemplateForSave(template, () => `alt-${Crypto.randomUUID()}`)
      await updateTemplate(sk, normalized)
      if (activeRef.current) router.replace({ pathname: '/designer/templates/[sk]', params: { sk } })
    } catch (err) {
      if (activeRef.current) {
        setError(err instanceof Error && err.message ? err.message : t('templates.saveFailed'))
        setSaving(false)
      }
    }
  }

  const handleCancel = () => {
    if (saving) return
    if (hasChanges) {
      Alert.alert(t('templates.discardTitle'), t('templates.discardMessage'), [
        { text: t('common.keepEditing'), style: 'cancel' },
        {
          text: t('common.discard'),
          style: 'destructive',
          onPress: () => router.replace({ pathname: '/designer/templates/[sk]', params: { sk: sk ?? '' } }),
        },
      ])
      return
    }
    router.back()
  }

  if (loading) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <LoadingBlock />
      </View>
    )
  }

  if (!template || !sk) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <ErrorBlock message={loadError ?? t('templates.notFound')} />
        <ActionButton label={t('templates.backToLibrary')} testID="template-edit-back" onPress={() => router.back()} />
      </View>
    )
  }

  const readOnly = template.is_owner !== true

  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: colors.bgBase }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View testID="template-edit-view" style={styles.container}>
          <SectionHeading title={t('templates.editTitle')} testID="template-edit-heading" />
          {readOnly ? <Banner message={t('templates.readOnlyOwner')} tone="info" testID="template-edit-readonly" /> : null}
          {error ? <Banner message={error} testID="template-edit-error" /> : null}

          <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="template-edit-meta">
            <SectionHeading title={t('templates.metaHeading')} />
            <TextField
              label={t('templates.nameLabel')}
              value={template.meta.name}
              onChange={value => patch(current => ({ ...current, meta: { ...current.meta, name: value } }))}
              testID="template-edit-name"
              disabled={readOnly}
            />
            <TextField
              label={t('templates.descriptionLabel')}
              value={template.meta.description ?? ''}
              onChange={value => patch(current => ({ ...current, meta: { ...current.meta, description: value } }))}
              testID="template-edit-description"
              multiline
              disabled={readOnly}
            />
            <TextField
              label={t('templates.programContextLabel')}
              value={template.meta.program_context ?? ''}
              onChange={value => patch(current => ({ ...current, meta: { ...current.meta, program_context: value } }))}
              testID="template-edit-context"
              multiline
              numberOfLines={4}
              disabled={readOnly}
            />
            <NumericField
              label={t('templates.estimatedWeeksLabel')}
              value={String(template.meta.estimated_weeks ?? 1)}
              onChange={value =>
                patch(current => ({
                  ...current,
                  meta: { ...current.meta, estimated_weeks: Number(value.replace(/[^\d]/g, '')) || 1 },
                }))
              }
              testID="template-edit-weeks"
              disabled={readOnly}
            />
            <NumericField
              label={t('templates.daysPerWeekLabel')}
              value={String(template.meta.days_per_week ?? 1)}
              onChange={value =>
                patch(current => ({
                  ...current,
                  meta: { ...current.meta, days_per_week: Number(value.replace(/[^\d]/g, '')) || 1 },
                }))
              }
              testID="template-edit-days"
              disabled={readOnly}
            />
          </View>

          <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]}>
            <TemplatePhasesEditor
              phases={template.phases}
              onChange={phases => patch(current => ({ ...current, phases }))}
              disabled={readOnly}
            />
          </View>

          <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]}>
            <TemplateSessionsEditor
              sessions={template.sessions}
              onChange={sessions => patch(current => ({ ...current, sessions }))}
              disabled={readOnly}
            />
          </View>

          <View style={styles.actions}>
            <ActionButton
              label={saving ? t('common.saving') : t('common.save')}
              testID="template-edit-save"
              prominent
              busy={saving}
              disabled={saving || readOnly}
              onPress={() => {
                void handleSave()
              }}
            />
            <ActionButton
              label={t('common.cancel')}
              testID="template-edit-cancel"
              onPress={handleCancel}
              disabled={saving}
            />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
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
  actions: {
    gap: 8,
  },
})
