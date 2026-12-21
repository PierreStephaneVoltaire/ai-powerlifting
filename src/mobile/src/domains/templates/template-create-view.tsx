import { useState } from 'react'
import { router } from 'expo-router'
import * as Crypto from 'expo-crypto'
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { createBlankTemplate, fetchTemplate, updateTemplate } from './templates-api'
import {
  ActionButton,
  Banner,
  InfoLine,
  NumericField,
  SCREEN_RADIUS,
  SectionHeading,
  TextField,
  cardStyle,
} from './templates-ui'
import { normalizeTemplateForSave, type TemplateSessionWithPlan } from './templates-model'
import { TemplateSessionsEditor } from './template-sessions-editor'

interface CreateForm {
  name: string
  description: string
  program_context: string
  estimated_weeks: string
  days_per_week: string
}

const INITIAL_FORM: CreateForm = {
  name: '',
  description: '',
  program_context: '',
  estimated_weeks: '4',
  days_per_week: '3',
}

export function TemplateCreateView() {
  const colors = useThemeColors()
  const [form, setForm] = useState<CreateForm>(INITIAL_FORM)
  const [sessions, setSessions] = useState<TemplateSessionWithPlan[]>([])
  const [nameError, setNameError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const update = (patch: Partial<CreateForm>) => {
    setForm(current => ({ ...current, ...patch }))
  }

  const handleCreate = async () => {
    if (saving) return
    if (!form.name.trim()) {
      setNameError(true)
      return
    }
    setNameError(false)
    setSaving(true)
    setError(null)
    try {
      const created = await createBlankTemplate({
        name: form.name.trim(),
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
        ...(form.program_context.trim() ? { program_context: form.program_context.trim() } : {}),
        estimated_weeks: Number(form.estimated_weeks) || 4,
        days_per_week: Number(form.days_per_week) || 3,
      })
      if (sessions.length > 0) {
        const loaded = await fetchTemplate(created.sk)
        const normalized = normalizeTemplateForSave(
          { ...loaded, sessions },
          () => `alt-${Crypto.randomUUID()}`,
        )
        await updateTemplate(created.sk, normalized)
      }
      router.replace({ pathname: '/designer/templates/[sk]/edit', params: { sk: created.sk } })
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('templates.createFailed'))
      setSaving(false)
    }
  }

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: colors.bgBase }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <View testID="template-create-view" style={styles.container}>
          <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS, gap: 14 }]}>
            <SectionHeading title={t('templates.newTitle')} testID="template-create-heading" />
            {error ? <Banner message={error} testID="template-create-error" /> : null}
            <TextField
              label={t('templates.nameLabel')}
              value={form.name}
              onChange={value => update({ name: value })}
              testID="template-create-name"
              placeholder={t('templates.namePlaceholder')}
              disabled={saving}
            />
            {nameError ? <Text style={{ color: colors.statusFailed, fontSize: 13 }}>{t('templates.nameRequired')}</Text> : null}
            <TextField
              label={t('templates.descriptionLabel')}
              value={form.description}
              onChange={value => update({ description: value })}
              testID="template-create-description"
              multiline
              disabled={saving}
            />
            <TextField
              label={t('templates.programContextLabel')}
              value={form.program_context}
              onChange={value => update({ program_context: value })}
              testID="template-create-context"
              multiline
              numberOfLines={4}
              disabled={saving}
            />
            <NumericField
              label={t('templates.estimatedWeeksLabel')}
              value={form.estimated_weeks}
              onChange={value => update({ estimated_weeks: value.replace(/[^\d]/g, '') })}
              testID="template-create-weeks"
              disabled={saving}
            />
            <NumericField
              label={t('templates.daysPerWeekLabel')}
              value={form.days_per_week}
              onChange={value => update({ days_per_week: value.replace(/[^\d]/g, '') })}
              testID="template-create-days"
              disabled={saving}
            />
          </View>

          <View style={[cardStyle(colors), { borderRadius: SCREEN_RADIUS }]} testID="template-create-sessions">
            <InfoLine>{t('templates.initialSessionsHint')}</InfoLine>
            <TemplateSessionsEditor sessions={sessions} onChange={setSessions} disabled={saving} />
          </View>

          <View style={styles.actions}>
            <ActionButton
              label={saving ? t('common.saving') : t('templates.createTemplate')}
              testID="template-create-submit"
              prominent
              busy={saving}
              disabled={saving}
              onPress={() => {
                void handleCreate()
              }}
            />
            <ActionButton
              label={t('common.cancel')}
              testID="template-create-cancel"
              onPress={() => router.back()}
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
