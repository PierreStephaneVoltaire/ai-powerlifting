import { useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'

export interface PlateInventoryEditorProps {
  unit: 'kg' | 'lb'
  plates: number[]
  onChange: (plates: number[]) => void
}

export function PlateInventoryEditor({ unit, plates, onChange }: PlateInventoryEditorProps) {
  const colors = useThemeColors()
  const [draft, setDraft] = useState('')

  const handleAdd = () => {
    const parsed = Number.parseFloat(draft.replace(',', '.').trim())
    if (!Number.isFinite(parsed) || parsed <= 0) return
    onChange([...plates, parsed])
    setDraft('')
  }

  const handleRemove = (plate: number) => {
    onChange(plates.filter(value => value !== plate))
  }

  return (
    <View testID="plate-inventory-editor" style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{t('tools.plate.inventoryTitle')}</Text>
        <Text style={[styles.subtitle, { color: colors.textMuted }]}>{t('tools.plate.inventoryHint')}</Text>
      </View>

      {plates.length > 0 ? (
        <View style={styles.chipWrap}>
          {plates.map(plate => (
            <View key={plate} style={[styles.chip, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle }]}>
              <Text style={[styles.chipText, { color: colors.textPrimary }, tabularNums]}>
                {`${plate} ${unit}`}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('tools.plate.removePlate', { plate, unit })}
                testID={`plate-inventory-remove-${plate}`}
                onPress={() => handleRemove(plate)}
                style={({ pressed }) => [styles.chipRemove, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Text style={{ color: colors.destructive, fontSize: 13, fontWeight: '800' }}>×</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : (
        <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
          {t('tools.plate.inventoryDefault', { unit: unit.toUpperCase() })}
        </Text>
      )}

      <View style={styles.addRow}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          keyboardType="decimal-pad"
          placeholder={t('tools.plate.addPlate', { unit })}
          placeholderTextColor={colors.textMuted}
          testID="plate-inventory-input"
          onSubmitEditing={handleAdd}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
        />
        <Pressable
          accessibilityRole="button"
          testID="plate-inventory-add"
          onPress={handleAdd}
          style={({ pressed }) => [styles.addButton, { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 }]}
        >
          <Text style={{ color: colors.onAccent, fontSize: 14, fontWeight: '700' }}>{t('tools.add')}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 11,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: 10,
    paddingRight: 6,
    paddingVertical: 5,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  chipRemove: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  input: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  addButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 12,
    paddingHorizontal: 18,
  },
})
