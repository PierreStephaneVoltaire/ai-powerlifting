import { useCallback, useEffect, useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import type {
  FederationStandard,
  FederationStandardEntry,
  MasterFederation,
} from '@powerlifting/types'
import { Stack } from 'expo-router'
import { t } from '@/i18n/strings'
import { useEntry } from '@/domains/entry'
import { useThemeColors } from '@/theme/colors'
import { fetchFederations, updateFederation, type FederationUpdatePayload } from './api'
import {
  addIpfWeightClassSet,
  buildEmptyStandard,
  federationId,
  newEntryId,
  resolveDisplayOptions,
  sortStandards,
  sortYears,
} from './model'
import { FederationCard } from './federation-card'

export function FederationsView() {
  const colors = useThemeColors()
  const { readOnly } = useEntry()
  const [federations, setFederations] = useState<MasterFederation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [pending, setPending] = useState<Record<string, FederationUpdatePayload>>({})
  const [savingId, setSavingId] = useState<string | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)
  const [query, setQuery] = useState('')

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      setError(false)
      try {
        const rows = await fetchFederations()
        if (!active) return
        setFederations(rows)
      } catch {
        if (!active) return
        setError(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [reloadToken])

  const setPatch = useCallback((id: string, patch: Partial<FederationUpdatePayload>) => {
    setPending((previous) => ({
      ...previous,
      [id]: { ...(previous[id] ?? {}), ...patch },
    }))
  }, [])

  const getStandards = useCallback((federation: MasterFederation): Record<string, FederationStandard> => {
    const id = federationId(federation)
    return pending[id]?.standards ?? federation.standards
  }, [pending])

  const updateStandards = useCallback((
    id: string,
    updater: (current: Record<string, FederationStandard>) => Record<string, FederationStandard>,
  ) => {
    setPending((previous) => {
      const current = previous[id]?.standards ?? federations.find((item) => federationId(item) === id)?.standards ?? {}
      return {
        ...previous,
        [id]: { ...(previous[id] ?? {}), standards: updater(current) },
      }
    })
  }, [federations])

  const addYear = useCallback((id: string) => {
    updateStandards(id, (current) => {
      const sorted = sortYears(Object.keys(current ?? {}))
      const next: Record<string, FederationStandard> = { ...current }
      const newYear = sorted.length === 0
        ? new Date().getFullYear()
        : Number(sorted[sorted.length - 1]) + 1
      const yearKey = String(newYear)
      if (!next[yearKey]) {
        next[yearKey] = {
          start_date: `${yearKey}-01-01`,
          end_date: `${yearKey}-12-31`,
          entries: [],
        }
      }
      return next
    })
  }, [updateStandards])

  const removeYear = useCallback((id: string, year: string) => {
    updateStandards(id, (current) => {
      const next = { ...current }
      delete next[year]
      return next
    })
  }, [updateStandards])

  const updateYearField = useCallback((id: string, year: string, key: 'start_date' | 'end_date', value: string) => {
    updateStandards(id, (current) => {
      const next = { ...current }
      const standard = next[year] ?? buildEmptyStandard()
      next[year] = { ...standard, [key]: value }
      return next
    })
  }, [updateStandards])

  const addStandard = useCallback((id: string, year: string) => {
    updateStandards(id, (current) => {
      const next = { ...current }
      const standard = next[year] ?? buildEmptyStandard()
      const entry: FederationStandardEntry = {
        id: newEntryId(),
        qualifying_total: 0,
      }
      next[year] = { ...standard, entries: [...standard.entries, entry] }
      return next
    })
  }, [updateStandards])

  const addIpfSet = useCallback((id: string, year: string) => {
    updateStandards(id, (current) => {
      const next = { ...current }
      const standard = next[year] ?? buildEmptyStandard()
      next[year] = addIpfWeightClassSet(standard)
      return next
    })
  }, [updateStandards])

  const updateEntry = useCallback((id: string, year: string, entryId: string, patch: Partial<FederationStandardEntry>) => {
    updateStandards(id, (current) => {
      const next = { ...current }
      const standard = next[year]
      if (!standard) return current
      next[year] = {
        ...standard,
        entries: standard.entries.map((entry) => (entry.id === entryId ? { ...entry, ...patch } : entry)),
      }
      return next
    })
  }, [updateStandards])

  const removeEntry = useCallback((id: string, year: string, entryId: string) => {
    updateStandards(id, (current) => {
      const next = { ...current }
      const standard = next[year]
      if (!standard) return current
      next[year] = { ...standard, entries: standard.entries.filter((entry) => entry.id !== entryId) }
      return next
    })
  }, [updateStandards])

  const save = useCallback(async (federation: MasterFederation) => {
    const id = federationId(federation)
    const patch = pending[id]
    if (!patch) return
    setSavingId(id)
    setSaveFailed(false)
    try {
      const sorted: FederationUpdatePayload = { ...patch }
      if (sorted.standards) {
        sorted.standards = sortStandards(sorted.standards)
      }
      await updateFederation(id, sorted)
      const fresh = await fetchFederations()
      setFederations(fresh)
      setPending((previous) => {
        const next = { ...previous }
        delete next[id]
        return next
      })
    } catch {
      setSaveFailed(true)
    } finally {
      setSavingId(null)
    }
  }, [pending])

  const visibleFederations = query.trim()
    ? federations.filter(federation => {
        const label = `${federation.name ?? ''} ${federation.abbreviation ?? ''} ${federation.region ?? ''}`.toLowerCase()
        return label.includes(query.trim().toLowerCase())
      })
    : federations

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <Stack.SearchBar
        placeholder={t('federations.searchPlaceholder')}
        onChangeText={event => setQuery(event.nativeEvent.text)}
        onSearchButtonPress={event => setQuery(event.nativeEvent.text)}
      />
      {loading ? (
        <View style={styles.centerBlock}>
          <ActivityIndicator color={colors.accent} />
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
        </View>
      ) : error ? (
        <View style={styles.centerBlock}>
          <Text style={{ color: colors.destructive, fontSize: 14 }}>{t('federations.loadFailed')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="federations-retry"
            onPress={() => setReloadToken((token) => token + 1)}
            style={({ pressed }) => [styles.retryButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      ) : federations.length === 0 ? (
        <View style={styles.centerBlock}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>
            {t('federations.empty')}
          </Text>
        </View>
      ) : (
        <FlatList
          data={visibleFederations}
          keyExtractor={(item) => federationId(item)}
          renderItem={({ item }) => {
            const id = federationId(item)
            const draft = pending[id]
            const standards = getStandards(item)
            const years = sortYears(Object.keys(standards ?? {}))
            const displayOptions = resolveDisplayOptions(draft?.display_options, item.display_options)
            const hasStandards = draft?.has_standards ?? item.has_standards
            const standardUnit = draft?.standard_unit !== undefined ? draft.standard_unit : item.standard_unit
            return (
              <FederationCard
                federation={item}
                id={id}
                draft={draft}
                standards={standards}
                years={years}
                displayOptions={displayOptions}
                hasStandards={hasStandards}
                standardUnit={standardUnit}
                readOnly={readOnly}
                saving={savingId === id}
                saveFailed={saveFailed}
                onPatch={(patch) => setPatch(id, patch)}
                onAddYear={() => addYear(id)}
                onRemoveYear={(year) => removeYear(id, year)}
                onUpdateYearField={(year, key, value) => updateYearField(id, year, key, value)}
                onAddStandard={(year) => addStandard(id, year)}
                onAddIpfSet={(year) => addIpfSet(id, year)}
                onUpdateEntry={(year, entryId, patch) => updateEntry(id, year, entryId, patch)}
                onRemoveEntry={(year, entryId) => removeEntry(id, year, entryId)}
                onSave={() => void save(item)}
              />
            )
          }}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
          keyboardDismissMode="on-drag"
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  header: {
    padding: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  heading: {
    fontSize: 13,
    lineHeight: 18,
  },
  centerBlock: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 24,
  },
  retryButton: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  list: {
    padding: 16,
    gap: 12,
    paddingBottom: 32,
  },
})
