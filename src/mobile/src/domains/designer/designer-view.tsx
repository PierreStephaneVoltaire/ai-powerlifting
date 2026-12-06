import type { Program } from '@powerlifting/types'
import { routePermission } from '@powerlifting/types'
import { useCallback, useEffect, useState } from 'react'
import { router } from 'expo-router'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { t } from '@/i18n/strings'
import { useThemeColors, type ThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { designerFetchProgram } from './api'
import { BlockTransitionPanel } from './block-transition-panel'
import { DesignerBanner, DesignerCard } from './ui'

const DESTINATIONS = [
  { path: '/designer/phases', title: 'designer.items.phasesTitle', description: 'designer.items.phasesDesc' },
  { path: '/designer/sessions', title: 'designer.items.sessionsTitle', description: 'designer.items.sessionsDesc' },
  { path: '/designer/templates', title: 'designer.items.templatesTitle', description: 'designer.items.templatesDesc' },
  { path: '/designer/import', title: 'designer.items.importTitle', description: 'designer.items.importDesc' },
  { path: '/designer/glossary', title: 'designer.items.glossaryTitle', description: 'designer.items.glossaryDesc' },
  { path: '/designer/competitions', title: 'designer.items.competitionsTitle', description: 'designer.items.competitionsDesc' },
  { path: '/designer/goals', title: 'designer.items.goalsTitle', description: 'designer.items.goalsDesc' },
  { path: '/designer/federations', title: 'designer.items.federationsTitle', description: 'designer.items.federationsDesc' },
] as const

function destinationVisible(path: string, signedIn: boolean, permissions: string[]): boolean {
  const permission = routePermission(path)
  return permission === null || (signedIn && permissions.includes(permission))
}

export function DesignerView() {
  const colors = useThemeColors()
  const { access, readOnly, selectedAthlete } = useEntry()
  const signedIn = access !== null
  const permissions = access?.permissions ?? []
  const [program, setProgram] = useState<Program | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  const reload = useCallback(async () => {
    setReloadKey(previous => previous + 1)
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      setError(false)
      try {
        const result = await designerFetchProgram()
        if (active) setProgram(result)
      } catch {
        if (active) setError(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [selectedAthlete, reloadKey])

  const destinations = DESTINATIONS.filter(
    destination => destinationVisible(destination.path, signedIn, permissions),
  )

  return (
    <ScrollView
      style={{ backgroundColor: colors.bgBase }}
      contentContainerStyle={styles.screen}
      contentInsetAdjustmentBehavior="automatic"
      testID="designer-view"
    >
      <Text style={[styles.heading, { color: colors.textPrimary }]}>{t('designer.title')}</Text>
      {readOnly ? <DesignerBanner tone="info" title={t('designer.readOnly')} testID="designer-read-only" /> : null}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : null}
      {error ? (
        <>
          <DesignerBanner tone="danger" title={t('designer.loadFailed')} testID="designer-load-error" />
          <DesignerCard testID="designer-retry-card">
            <Pressable
              accessibilityRole="button"
              testID="designer-retry"
              onPress={() => { void reload() }}
              style={({ pressed }) => [styles.retry, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={[styles.retryText, { color: colors.textPrimary }]}>{t('common.retry')}</Text>
            </Pressable>
          </DesignerCard>
        </>
      ) : null}
      {program ? <BlockTransitionPanel program={program} reload={reload} /> : null}
      <View style={styles.grid}>
        {destinations.map(destination => (
          <DestinationCard key={destination.path} destination={destination} colors={colors} />
        ))}
      </View>
    </ScrollView>
  )
}

function DestinationCard({ destination, colors }: { destination: (typeof DESTINATIONS)[number]; colors: ThemeColors }) {
  const path = destination.path
  return (
    <Pressable
      accessibilityRole="button"
      testID={`designer-destination-${path.replace(/[^a-z]/g, '-')}`}
      onPress={() => { router.push(path) }}
      style={({ pressed }) => [
        styles.destination,
        { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <Text style={[styles.destinationTitle, { color: colors.textPrimary }]}>{t(destination.title)}</Text>
      <Text style={[styles.destinationDesc, { color: colors.textSecondary }]}>{t(destination.description)}</Text>
      <Text style={[styles.destinationOpen, { color: colors.accent }]}>{t('designer.open')}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  screen: {
    padding: 16,
    gap: 12,
  },
  heading: {
    fontSize: 24,
    fontWeight: '700',
  },
  center: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  retry: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    fontSize: 15,
    fontWeight: '600',
  },
  grid: {
    gap: 10,
  },
  destination: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 4,
  },
  destinationTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  destinationDesc: {
    fontSize: 13,
    lineHeight: 18,
  },
  destinationOpen: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 6,
  },
})
