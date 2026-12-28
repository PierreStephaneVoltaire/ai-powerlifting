import { StyleSheet, Text, View } from 'react-native'
import type { CustomExportPreview } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { Card, CardTitle, Chip, Muted, Row } from '@/domains/analysis/ui'

interface PreviewCardProps {
  preview: CustomExportPreview
  replaceExisting: boolean
  onChangeReplaceExisting: (value: boolean) => void
}

export function PreviewCard({ preview, replaceExisting, onChangeReplaceExisting }: PreviewCardProps) {
  const colors = useThemeColors()
  const conflicts = preview.conflicts ?? []
  const wouldOverwrite = preview.would_overwrite ?? 0

  return (
    <Card testID="custom-exports-preview">
      <CardTitle>{t('customExports.previewTitle')}</CardTitle>
      {preview.truncated ? <Muted>{t('customExports.previewTruncated')}</Muted> : null}

      <Row>
        <Chip
          label={t('customExports.fillEmptyOnly')}
          active={!replaceExisting}
          testID="custom-exports-fill-empty-only"
          onPress={() => onChangeReplaceExisting(false)}
        />
        <Chip
          label={t('customExports.replaceExisting')}
          active={replaceExisting}
          testID="custom-exports-replace-existing"
          onPress={() => onChangeReplaceExisting(true)}
        />
      </Row>

      {wouldOverwrite > 0 || conflicts.length > 0 ? (
        <View style={styles.warnings} testID="custom-exports-conflicts">
          <Text style={{ color: colors.statusSkipped, fontSize: 12, fontWeight: '700' }}>
            {t('customExports.previewConflicts')}
          </Text>
          {wouldOverwrite > 0 ? (
            <Text style={{ color: colors.statusSkipped, fontSize: 12 }}>
              {t('customExports.wouldOverwriteCount', { count: wouldOverwrite })}
            </Text>
          ) : null}
          {conflicts.slice(0, 10).map((conflict, index) => (
            <Text key={`conflict-${index}`} style={{ color: colors.statusSkipped, fontSize: 12 }}>
              • {conflict}
            </Text>
          ))}
        </View>
      ) : null}

      {preview.warnings.length > 0 ? (
        <View style={styles.warnings}>
          <Text style={{ color: colors.statusSkipped, fontSize: 12, fontWeight: '700' }}>
            {t('customExports.previewWarnings')}
          </Text>
          {preview.warnings.map((warning, index) => (
            <Text key={`${warning}-${index}`} style={{ color: colors.statusSkipped, fontSize: 12 }}>
              • {warning}
            </Text>
          ))}
        </View>
      ) : null}

      {preview.sheets.length === 0 ? (
        <Muted>{t('customExports.previewEmpty')}</Muted>
      ) : (
        preview.sheets.map((sheet) => (
          <View key={sheet.name} style={styles.previewSheet}>
            <Text style={[styles.sheetName, { color: colors.textPrimary }]}>{sheet.name}</Text>
            {sheet.headers.map((headerRow, index) => (
              <Text
                key={`header-${index}`}
                style={[styles.previewLine, { color: colors.textSecondary, fontWeight: '700' }]}
                numberOfLines={1}
              >
                {headerRow.join(' · ')}
              </Text>
            ))}
            {sheet.rows.slice(0, 6).map((row, index) => (
              <Text
                key={`row-${index}`}
                style={[styles.previewLine, { color: colors.textSecondary }, tabularNums]}
                numberOfLines={1}
              >
                {row.join(' · ')}
              </Text>
            ))}
          </View>
        ))
      )}
    </Card>
  )
}

const styles = StyleSheet.create({
  warnings: {
    gap: 2,
  },
  previewSheet: {
    gap: 2,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.25)',
  },
  sheetName: {
    fontSize: 13,
    fontWeight: '700',
  },
  previewLine: {
    fontSize: 11,
    lineHeight: 15,
  },
})
