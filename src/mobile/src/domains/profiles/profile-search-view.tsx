import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  Text,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'
import {
  fetchFederations,
  fetchTagCatalog,
  searchProfilePage,
  type ProfileSearchInput,
  type PublicProfile,
} from '@/domains/profiles/profiles'
import { t } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { ProfileCard } from './profile-card'
import { ProfileFilterSheet, type FederationOption } from './profile-filter-sheet'
import {
  DEFAULT_SEARCH_FILTERS,
  filtersFromSnapshot,
  readProfileSearchSnapshot,
  writeProfileSearchSnapshot,
  type ProfileSearchFilters,
  type ProfileSearchSnapshot,
} from './search-state'

export interface ProfileSearchViewProps {
  signedIn?: boolean
}

function toSearchInput(filters: ProfileSearchFilters): ProfileSearchInput {
  return {
    query: filters.query || undefined,
    tags: filters.tags,
    federations: filters.federations,
    tag_mode: filters.tagMode,
    ...(filters.role ? { role: filters.role } : {}),
  }
}

export function ProfileSearchView({ signedIn = false }: ProfileSearchViewProps) {
  const colors = useThemeColors()
  const restored = readProfileSearchSnapshot()
  const [applied, setApplied] = useState<ProfileSearchFilters>(() =>
    restored ? filtersFromSnapshot(restored) : DEFAULT_SEARCH_FILTERS,
  )
  const [queryInput, setQueryInput] = useState(applied.query)
  const [results, setResults] = useState<PublicProfile[]>(() => restored?.profiles ?? [])
  const [nextCursor, setNextCursor] = useState<string | null>(() => restored?.nextCursor ?? null)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [tagOptions, setTagOptions] = useState<string[]>([])
  const [federationOptions, setFederationOptions] = useState<FederationOption[]>([])
  const [optionsLoading, setOptionsLoading] = useState(true)
  const [optionsError, setOptionsError] = useState(false)

  const listRef = useRef<FlatList<PublicProfile>>(null)
  const scrollOffsetRef = useRef(restored?.scrollOffset ?? 0)
  const cursorRef = useRef<string | null>(restored?.nextCursor ?? null)
  const requestRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const skipInitialSearch = useRef(Boolean(restored?.profiles.length))
  const snapshotDataRef = useRef<Omit<ProfileSearchSnapshot, 'scrollOffset'>>({
    ...DEFAULT_SEARCH_FILTERS,
    profiles: [],
    nextCursor: null,
  })

  const runSearch = useCallback(async (filters: ProfileSearchFilters, append = false) => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const request = ++requestRef.current
    setError(false)
    if (append) setLoadingMore(true)
    else setLoading(true)
    try {
      const input = toSearchInput(filters)
      if (append && cursorRef.current) input.cursor = cursorRef.current
      const page = await searchProfilePage(input, controller.signal)
      if (request !== requestRef.current) return
      setResults(previous => (append ? [...previous, ...page.profiles] : page.profiles))
      setNextCursor(page.next_cursor)
      cursorRef.current = page.next_cursor
      if (!append) {
        scrollOffsetRef.current = 0
        listRef.current?.scrollToOffset({ offset: 0, animated: false })
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return
      if (request !== requestRef.current) return
      setError(true)
    } finally {
      if (request === requestRef.current) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }, [])

  useEffect(() => {
    if (skipInitialSearch.current) {
      skipInitialSearch.current = false
      return
    }
    void runSearch(applied)
  }, [applied, runSearch])

  const loadOptions = useCallback(() => {
    Promise.all([fetchTagCatalog(), fetchFederations()])
      .then(([catalog, library]) => {
        setTagOptions(catalog.filter(tag => tag.status === 'approved').map(tag => tag.tag))
        setFederationOptions(
          library.map(federation => ({
            value: federation.pk,
            label: federation.abbreviation || federation.name,
          })),
        )
        setOptionsError(false)
        setOptionsLoading(false)
      })
      .catch(() => {
        setOptionsError(true)
        setOptionsLoading(false)
      })
  }, [])

  const retryOptions = useCallback(() => {
    setOptionsLoading(true)
    setOptionsError(false)
    loadOptions()
  }, [loadOptions])

  useEffect(() => {
    loadOptions()
  }, [loadOptions])

  useEffect(() => {
    snapshotDataRef.current = { ...applied, profiles: results, nextCursor }
    writeProfileSearchSnapshot({ ...snapshotDataRef.current, scrollOffset: scrollOffsetRef.current })
  }, [applied, results, nextCursor])

  useEffect(() => {
    const offset = scrollOffsetRef.current
    if (offset <= 0) return
    const frame = requestAnimationFrame(() => {
      listRef.current?.scrollToOffset({ offset, animated: false })
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offset = event.nativeEvent.contentOffset.y
    scrollOffsetRef.current = offset
    writeProfileSearchSnapshot({ ...snapshotDataRef.current, scrollOffset: offset })
  }, [])

  const submitQuery = useCallback(() => {
    setApplied(previous => ({ ...previous, query: queryInput.trim() }))
  }, [queryInput])

  const activeFilterCount =
    (applied.role ? 1 : 0) + applied.tags.length + applied.federations.length + (applied.tagMode !== 'and' ? 1 : 0)

  const showLoading = loading && results.length === 0
  const showEmpty = !loading && !error && results.length === 0
  const showMoreButton = nextCursor ? (
    <Pressable
      onPress={() => void runSearch(applied, true)}
      disabled={loading || loadingMore}
      accessibilityRole="button"
      accessibilityState={{ disabled: loading || loadingMore }}
      style={({ pressed }) => ({
        minHeight: 48,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.bgSurface,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        opacity: pressed || loading || loadingMore ? 0.7 : 1,
        marginVertical: 4,
      })}
    >
      {loadingMore ? (
        <ActivityIndicator color={colors.accent} />
      ) : (
        <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.showMore')}</Text>
      )}
    </Pressable>
  ) : null

  return (
    <View style={{ flex: 1, backgroundColor: colors.bgBase }}>
      <View
        style={{
          padding: 16,
          gap: 12,
          backgroundColor: colors.bgSurface,
          borderBottomWidth: 1,
          borderBottomColor: colors.borderSubtle,
        }}
      >
        <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
          {signedIn ? t('profiles.heading') : t('profiles.description')}
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            value={queryInput}
            onChangeText={setQueryInput}
            onSubmitEditing={submitQuery}
            placeholder={t('profiles.searchPlaceholder')}
            placeholderTextColor={colors.textMuted}
            returnKeyType="search"
            submitBehavior="submit"
            accessibilityLabel={t('profiles.searchPlaceholder')}
            style={{
              flex: 1,
              minHeight: 44,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
              backgroundColor: colors.bgBase,
              paddingHorizontal: 12,
              color: colors.textPrimary,
              fontSize: 15,
            }}
          />
          <Pressable
            onPress={submitQuery}
            accessibilityRole="button"
            accessibilityLabel={t('nav.search')}
            style={({ pressed }) => ({
              minHeight: 44,
              justifyContent: 'center',
              paddingHorizontal: 14,
              borderRadius: 10,
              backgroundColor: colors.accent,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <Text style={{ color: colors.onAccent, fontWeight: '700', fontSize: 14 }}>
              {t('nav.search')}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setSheetOpen(true)}
            accessibilityRole="button"
            style={({ pressed }) => ({
              minHeight: 44,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 12,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
              backgroundColor: colors.bgElevated,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <Text style={{ color: colors.textPrimary, fontWeight: '600', fontSize: 14 }}>
              {t('profiles.filters')}
            </Text>
            {activeFilterCount > 0 ? (
              <View
                style={{
                  minWidth: 20,
                  height: 20,
                  borderRadius: 10,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: colors.accent,
                  paddingHorizontal: 4,
                }}
              >
                <Text style={{ color: colors.onAccent, fontSize: 11, fontWeight: '700' }}>{activeFilterCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </View>

      {error ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            margin: 16,
            marginBottom: 0,
            padding: 12,
            borderRadius: 12,
            backgroundColor: colors.bgSurface,
            borderWidth: 1,
            borderColor: colors.destructive,
          }}
        >
          <Text style={{ flex: 1, color: colors.destructive, fontSize: 13 }}>{t('common.error')}</Text>
          <Pressable
            onPress={() => void runSearch(applied)}
            accessibilityRole="button"
            hitSlop={8}
            style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}
          >
            <Text style={{ color: colors.accent, fontWeight: '600' }}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={{ flex: 1 }}>
        {showLoading ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
            <ActivityIndicator color={colors.accent} />
            <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('profiles.loadingResults')}</Text>
          </View>
        ) : showEmpty ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 24 }}>
            <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: '600' }}>
              {t('profiles.noResults')}
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13, textAlign: 'center' }}>
              {t('profiles.noResultsHint')}
            </Text>
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={results}
            keyExtractor={item => item.nickname}
            renderItem={({ item }) => <ProfileCard profile={item} />}
            contentContainerStyle={{ padding: 16, gap: 12 }}
            onScroll={handleScroll}
            scrollEventThrottle={16}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            contentInsetAdjustmentBehavior="automatic"
            ListFooterComponent={showMoreButton ?? undefined}
            ListFooterComponentStyle={{ paddingBottom: 32 }}
          />
        )}
      </View>

      <ProfileFilterSheet
        key={sheetOpen ? 'open' : 'closed'}
        open={sheetOpen}
        initialFilters={applied}
        tagOptions={tagOptions}
        federationOptions={federationOptions}
        optionsLoading={optionsLoading}
        optionsError={optionsError}
        onRetryOptions={retryOptions}
        onApply={filters => {
          setSheetOpen(false)
          setApplied({ ...filters, query: queryInput.trim() })
        }}
        onClose={() => setSheetOpen(false)}
      />
    </View>
  )
}