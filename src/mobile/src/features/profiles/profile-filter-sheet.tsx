import { useState } from 'react'
import { Modal, Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t } from '@/i18n/strings'
import { useThemeColors, type ThemeColors } from '@/theme/colors'
import {
  DEFAULT_SEARCH_FILTERS,
  type ProfileSearchFilters,
  type RoleFilter,
  type TagModeFilter,
} from './search-state'

export interface FederationOption {
  value: string
  label: string
}

type RoleSegmentValue = 'any' | 'athlete' | 'coach'

interface ProfileFilterSheetProps {
  open: boolean
  initialFilters: ProfileSearchFilters
  tagOptions: string[]
  federationOptions: FederationOption[]
  optionsLoading: boolean
  optionsError: boolean
  onRetryOptions: () => void
  onApply: (filters: ProfileSearchFilters) => void
  onClose: () => void
}

interface SegmentOption<T extends string> {
  value: T
  label: string
}

function SegmentedRow<T extends string>({
  options,
  value,
  onSelect,
  colors,
}: {
  options: readonly SegmentOption<T>[]
  value: T
  onSelect: (value: T) => void
  colors: ThemeColors
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        backgroundColor: colors.bgElevated,
        padding: 3,
        gap: 3,
      }}
    >
      {options.map(option => {
        const selected = option.value === value
        return (
          <Pressable
            key={option.value}
            onPress={() => onSelect(option.value)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            style={{
              flex: 1,
              minHeight: 40,
              borderRadius: 8,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 8,
              backgroundColor: selected ? colors.accentBlueDim : 'transparent',
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                fontSize: 13,
                fontWeight: '600',
                color: selected ? colors.accent : colors.textSecondary,
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

function OptionRow({
  label,
  selected,
  onPress,
  colors,
}: {
  label: string
  selected: boolean
  onPress: () => void
  colors: ThemeColors
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={label}
      style={({ pressed }) => ({
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 10,
        backgroundColor: pressed ? colors.bgElevated : 'transparent',
      })}
    >
      <Text
        numberOfLines={2}
        style={{
          flex: 1,
          fontSize: 14,
          color: selected ? colors.textPrimary : colors.textSecondary,
          fontWeight: selected ? '600' : '400',
        }}
      >
        {label}
      </Text>
      {selected ? (
        <Text style={{ color: colors.accent, fontSize: 15, fontWeight: '700' }}>{'\u2713'}</Text>
      ) : null}
    </Pressable>
  )
}

function SectionLabel({ label, colors }: { label: string; colors: ThemeColors }) {
  return (
    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
      {label}
    </Text>
  )
}

function OptionsMessage({
  kind,
  colors,
  onRetry,
}: {
  kind: 'loading' | 'error' | 'empty'
  colors: ThemeColors
  onRetry: () => void
}) {
  if (kind === 'loading') {
    return (
      <Text style={{ color: colors.textMuted, fontSize: 13, paddingVertical: 8 }}>{t('common.loading')}</Text>
    )
  }
  if (kind === 'empty') {
    return (
      <Text style={{ color: colors.textMuted, fontSize: 13, paddingVertical: 8 }}>{t('profiles.noResults')}</Text>
    )
  }
  return (
    <View style={{ gap: 8, paddingVertical: 4 }}>
      <Text style={{ color: colors.destructive, fontSize: 13 }}>{t('common.error')}</Text>
      <Pressable
        onPress={onRetry}
        accessibilityRole="button"
        style={{
          alignSelf: 'flex-start',
          minHeight: 44,
          justifyContent: 'center',
          paddingHorizontal: 12,
          borderRadius: 10,
          backgroundColor: colors.bgElevated,
        }}
      >
        <Text style={{ color: colors.accent, fontWeight: '600' }}>{t('common.retry')}</Text>
      </Pressable>
    </View>
  )
}

export function ProfileFilterSheet({
  open,
  initialFilters,
  tagOptions,
  federationOptions,
  optionsLoading,
  optionsError,
  onRetryOptions,
  onApply,
  onClose,
}: ProfileFilterSheetProps) {
  const colors = useThemeColors()
  const insets = useSafeAreaInsets()
  const [draft, setDraft] = useState<ProfileSearchFilters>(initialFilters)

  const toggleValue = (key: 'tags' | 'federations', value: string) => {
    setDraft(previous => {
      const list = previous[key]
      return {
        ...previous,
        [key]: list.includes(value) ? list.filter(item => item !== value) : [...list, value],
      }
    })
  }

  const setRole = (value: RoleSegmentValue) => {
    const role: RoleFilter = value === 'any' ? null : value
    setDraft(previous => ({ ...previous, role }))
  }

  const setTagMode = (value: TagModeFilter) => {
    setDraft(previous => ({ ...previous, tagMode: value }))
  }

  const optionsKind = optionsLoading ? 'loading' : optionsError ? 'error' : 'ready'

  return (
    <Modal visible={open} animationType="slide" transparent statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.4)' }}
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          onPress={onClose}
        />
        <View
          style={{
            backgroundColor: colors.bgSurface,
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            maxHeight: '85%',
            paddingBottom: insets.bottom + 12,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 16,
              paddingVertical: 8,
              borderBottomWidth: 1,
              borderBottomColor: colors.borderSubtle,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: '700', color: colors.textPrimary }}>
              {t('profiles.filters')}
            </Text>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              hitSlop={8}
              style={{ minHeight: 44, minWidth: 44, alignItems: 'flex-end', justifyContent: 'center' }}
            >
              <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '600' }}>{t('common.close')}</Text>
            </Pressable>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 16 }}>
            <View style={{ gap: 6 }}>
              <SectionLabel label={t('profiles.role')} colors={colors} />
              <SegmentedRow<RoleSegmentValue>
                colors={colors}
                value={draft.role ?? 'any'}
                onSelect={setRole}
                options={[
                  { value: 'any', label: t('profiles.roleAny') },
                  { value: 'athlete', label: t('profiles.roleAthlete') },
                  { value: 'coach', label: t('profiles.roleCoach') },
                ]}
              />
            </View>

            <View style={{ gap: 6 }}>
              <SectionLabel label={t('profiles.matchTags')} colors={colors} />
              <SegmentedRow<TagModeFilter>
                colors={colors}
                value={draft.tagMode}
                onSelect={setTagMode}
                options={[
                  { value: 'and', label: t('profiles.tagModeAnd') },
                  { value: 'or', label: t('profiles.tagModeOr') },
                ]}
              />
            </View>

            <View style={{ gap: 6 }}>
              <SectionLabel label={t('profiles.tags')} colors={colors} />
              {optionsKind === 'ready' && tagOptions.length === 0 ? (
                <OptionsMessage kind="empty" colors={colors} onRetry={onRetryOptions} />
              ) : null}
              {optionsKind !== 'ready' ? (
                <OptionsMessage kind={optionsKind} colors={colors} onRetry={onRetryOptions} />
              ) : null}
              {optionsKind === 'ready'
                ? tagOptions.map(tag => (
                    <OptionRow
                      key={tag}
                      label={tag}
                      selected={draft.tags.includes(tag)}
                      onPress={() => toggleValue('tags', tag)}
                      colors={colors}
                    />
                  ))
                : null}
            </View>

            <View style={{ gap: 6 }}>
              <SectionLabel label={t('profiles.federation')} colors={colors} />
              {optionsKind !== 'ready' ? (
                <OptionsMessage kind={optionsKind} colors={colors} onRetry={onRetryOptions} />
              ) : federationOptions.length === 0 ? (
                <OptionsMessage kind="empty" colors={colors} onRetry={onRetryOptions} />
              ) : (
                federationOptions.map(option => (
                  <OptionRow
                    key={option.value}
                    label={option.label}
                    selected={draft.federations.includes(option.value)}
                    onPress={() => toggleValue('federations', option.value)}
                    colors={colors}
                  />
                ))
              )}
            </View>
          </ScrollView>
          <View
            style={{
              flexDirection: 'row',
              gap: 10,
              paddingHorizontal: 16,
              paddingTop: 12,
              borderTopWidth: 1,
              borderTopColor: colors.borderSubtle,
            }}
          >
            <Pressable
              onPress={() => onApply(DEFAULT_SEARCH_FILTERS)}
              accessibilityRole="button"
              style={({ pressed }) => ({
                flex: 1,
                minHeight: 48,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.bgElevated,
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>{t('profiles.clear')}</Text>
            </Pressable>
            <Pressable
              onPress={() => onApply(draft)}
              accessibilityRole="button"
              style={({ pressed }) => ({
                flex: 1,
                minHeight: 48,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.accent,
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <Text style={{ color: colors.onAccent, fontWeight: '700' }}>{t('profiles.apply')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  )
}