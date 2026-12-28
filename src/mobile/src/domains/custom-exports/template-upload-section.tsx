import { StyleSheet, Text, TextInput, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { Badge, Body, LinkButton, Muted, Row } from '@/domains/analysis/ui'
import type { HumanizedValidation, UploadedTemplateFile } from './model'

interface TemplateUploadSectionProps {
  templateFile: UploadedTemplateFile | null
  instructions: string
  validating: boolean
  disabled?: boolean
  validation: HumanizedValidation | null
  onPickFile: () => void
  onRemoveFile: () => void
  onChangeInstructions: (value: string) => void
  onValidate: () => void
}

export function TemplateUploadSection({
  templateFile,
  instructions,
  validating,
  disabled,
  validation,
  onPickFile,
  onRemoveFile,
  onChangeInstructions,
  onValidate,
}: TemplateUploadSectionProps) {
  const colors = useThemeColors()

  return (
    <View style={styles.section} testID="custom-exports-template-section">
      <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>
        {t('customExports.template.title')}
      </Text>
      <Body>{t('customExports.template.hint')}</Body>

      <Row>
        <LinkButton
          label={templateFile ? t('customExports.template.replace') : t('customExports.template.choose')}
          testID="custom-exports-template-pick"
          disabled={disabled || validating}
          onPress={onPickFile}
        />
        {templateFile ? (
          <LinkButton
            label={t('customExports.template.remove')}
            testID="custom-exports-template-remove"
            disabled={disabled || validating}
            onPress={onRemoveFile}
          />
        ) : null}
      </Row>

      {templateFile ? (
        <Text
          testID="custom-exports-template-filename"
          numberOfLines={1}
          style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '600' }}
        >
          {templateFile.name}
        </Text>
      ) : (
        <Muted>{t('customExports.template.noFile')}</Muted>
      )}

      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
          {t('customExports.template.instructionsLabel')}
        </Text>
        <TextInput
          testID="custom-exports-input-instructions"
          value={instructions}
          onChangeText={onChangeInstructions}
          placeholder={t('customExports.template.instructionsPlaceholder')}
          placeholderTextColor={colors.textMuted}
          multiline
          style={[
            styles.input,
            styles.multiline,
            { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated },
          ]}
        />
      </View>

      <Row>
        <LinkButton
          label={validating ? t('customExports.template.validating') : t('customExports.template.validate')}
          testID="custom-exports-template-validate"
          disabled={disabled || validating || !templateFile}
          onPress={onValidate}
        />
      </Row>

      {validation ? (
        <View style={styles.verdict} testID="custom-exports-validation-result">
          <Row>
            <Badge
              label={t('customExports.template.confidence', { level: validation.confidence })}
              tone={validation.confidence === 'high' ? 'accent' : validation.confidence === 'medium' ? 'warning' : undefined}
            />
            {validation.valid && validation.hasSpec ? (
              <Text style={{ color: colors.statusCompleted, fontSize: 12 }}>
                {t('customExports.template.validated')}
              </Text>
            ) : null}
          </Row>

          {validation.blockers.length > 0 ? (
            <View style={styles.messageList}>
              <Text style={{ color: colors.statusFailed, fontSize: 12, fontWeight: '700' }}>
                {t('customExports.template.blockersTitle')}
              </Text>
              {validation.blockers.map((blocker, index) => (
                <Text key={`blocker-${index}`} style={{ color: colors.statusFailed, fontSize: 12 }}>
                  • {blocker}
                </Text>
              ))}
            </View>
          ) : null}

          {validation.warnings.length > 0 ? (
            <View style={styles.messageList}>
              <Text style={{ color: colors.statusSkipped, fontSize: 12, fontWeight: '700' }}>
                {t('customExports.template.warningsTitle')}
              </Text>
              {validation.warnings.map((warning, index) => (
                <Text key={`warn-${index}`} style={{ color: colors.statusSkipped, fontSize: 12 }}>
                  • {warning}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  section: {
    gap: 8,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.25)',
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  fieldGroup: {
    gap: 4,
  },
  fieldLabel: {
    fontSize: 12,
  },
  input: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  multiline: {
    minHeight: 58,
    textAlignVertical: 'top',
  },
  verdict: {
    gap: 6,
    paddingTop: 4,
  },
  messageList: {
    gap: 2,
  },
})
