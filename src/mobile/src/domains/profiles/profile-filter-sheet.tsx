import { useState } from 'react'
import {
  BottomSheet,
  Button,
  Column,
  Host,
  ListItem,
  Picker,
  Row,
  ScrollView,
  Spacer,
  Text,
} from '@expo/ui'
import { Platform, useColorScheme } from 'react-native'
import { selectableModifier, weightModifier } from './compose-modifiers'
import type { UniversalStyle } from '@expo/ui'
import { selectedTraits } from './selected-trait'
import { t } from '@/i18n/strings'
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

function OptionsMessage({ kind, onRetry }: { kind: 'loading' | 'error' | 'empty'; onRetry: () => void }) {
  if (kind === 'loading') {
    return (
      <Text textStyle={{ fontSize: 13, color: '#94a3b8' }}>{t('common.loading')}</Text>
    )
  }
  if (kind === 'empty') {
    return (
      <Text textStyle={{ fontSize: 13, color: '#94a3b8' }}>{t('profiles.noResults')}</Text>
    )
  }
  return (
    <Row spacing={8} alignment='center'>
      <Text textStyle={{ fontSize: 13, color: '#ef4444' }}>{t('common.error')}</Text>
      <Button label={t('common.retry')} variant='text' onPress={onRetry} />
    </Row>
  )
}

interface ToggleRowProps {
  label: string
  testID: string
  selected: boolean
  onToggle: () => void
}

function ToggleRow({ label, testID, selected, onToggle }: ToggleRowProps) {
  const isAndroid = Platform.OS === 'android'
  const onPress = isAndroid ? undefined : onToggle
  const androidSelectable = selectableModifier(selected, onToggle, 'checkbox')
  const modifiers = Platform.select({
    android: androidSelectable ? [androidSelectable] : undefined,
    ios: selectedTraits(selected),
    default: undefined,
  })

  return (
    <ListItem
      onPress={onPress}
      testID={testID}
      modifiers={modifiers}
      trailing={
        selected ? (
          <Text textStyle={{ fontSize: 16, fontWeight: '700', color: '#208AEF' }}>{'\u2713'}</Text>
        ) : undefined
      }
    >
      {label}
    </ListItem>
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
  const colorScheme = useColorScheme()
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
  const scrollWeight = weightModifier(1)

  return (
    <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
      <BottomSheet
        isPresented={open}
        onDismiss={onClose}
        snapPoints={['half', 'full']}
        contentPadding={0}
        testID='profile-filter-sheet'
      >
        <Column spacing={0}>
          <Row alignment='center' spacing={8} style={{ paddingHorizontal: 16, paddingVertical: 12 }}>
            <Text textStyle={{ fontSize: 16, fontWeight: '700' }}>{t('profiles.filters')}</Text>
            <Spacer flexible />
            <Button label={t('common.close')} variant='text' onPress={onClose} />
          </Row>

          <ScrollView
            testID='filter-options-scroll'
            style={Platform.OS === 'web' ? ({ flex: 1 } as UniversalStyle) : undefined}
            modifiers={scrollWeight ? [scrollWeight] : undefined}
          >
            <Column spacing={16} style={{ paddingHorizontal: 16, paddingBottom: 16 }}>
              <Column spacing={6}>
                <Text textStyle={{ fontSize: 12, fontWeight: '700', color: '#94a3b8' }}>{t('profiles.role')}</Text>
                <Picker<RoleSegmentValue>
                  selectedValue={draft.role ?? 'any'}
                  onValueChange={setRole}
                  accessibilityLabel={t('profiles.role')}
                  testID='filter-role'
                >
                  <Picker.Item label={t('profiles.roleAny')} value='any' />
                  <Picker.Item label={t('profiles.roleAthlete')} value='athlete' />
                  <Picker.Item label={t('profiles.roleCoach')} value='coach' />
                </Picker>
              </Column>

              <Column spacing={6}>
                <Text textStyle={{ fontSize: 12, fontWeight: '700', color: '#94a3b8' }}>{t('profiles.matchTags')}</Text>
                <Picker<TagModeFilter>
                  selectedValue={draft.tagMode}
                  onValueChange={setTagMode}
                  accessibilityLabel={t('profiles.matchTags')}
                  testID='filter-tag-mode'
                >
                  <Picker.Item label={t('profiles.tagModeAnd')} value='and' />
                  <Picker.Item label={t('profiles.tagModeOr')} value='or' />
                </Picker>
              </Column>

              <Column spacing={6}>
                <Text textStyle={{ fontSize: 12, fontWeight: '700', color: '#94a3b8' }}>{t('profiles.tags')}</Text>
                {optionsKind !== 'ready' ? (
                  <OptionsMessage kind={optionsKind} onRetry={onRetryOptions} />
                ) : tagOptions.length === 0 ? (
                  <OptionsMessage kind='empty' onRetry={onRetryOptions} />
                ) : (
                  <Column spacing={8} testID='filter-tags'>
                    {tagOptions.map(tag => (
                      <ToggleRow
                        key={tag}
                        label={tag}
                        testID={`filter-tag-${tag}`}
                        selected={draft.tags.includes(tag)}
                        onToggle={() => toggleValue('tags', tag)}
                      />
                    ))}
                  </Column>
                )}
              </Column>

              <Column spacing={6}>
                <Text textStyle={{ fontSize: 12, fontWeight: '700', color: '#94a3b8' }}>{t('profiles.federation')}</Text>
                {optionsKind !== 'ready' ? (
                  <OptionsMessage kind={optionsKind} onRetry={onRetryOptions} />
                ) : federationOptions.length === 0 ? (
                  <OptionsMessage kind='empty' onRetry={onRetryOptions} />
                ) : (
                  <Column spacing={8} testID='filter-federations'>
                    {federationOptions.map(option => (
                      <ToggleRow
                        key={option.value}
                        label={option.label}
                        testID={`filter-federation-${option.value}`}
                        selected={draft.federations.includes(option.value)}
                        onToggle={() => toggleValue('federations', option.value)}
                      />
                    ))}
                  </Column>
                )}
              </Column>
            </Column>
          </ScrollView>

          <Row spacing={10} style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16 }}>
            <Button
              label={t('profiles.clear')}
              variant='outlined'
              onPress={() => onApply({ ...DEFAULT_SEARCH_FILTERS, query: draft.query })}
              testID='filter-clear'
            />
            <Button
              label={t('profiles.apply')}
              variant='filled'
              onPress={() => onApply(draft)}
              testID='filter-apply'
            />
          </Row>
        </Column>
      </BottomSheet>
    </Host>
  )
}
