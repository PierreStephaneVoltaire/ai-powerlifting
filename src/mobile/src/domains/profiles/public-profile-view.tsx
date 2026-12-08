import { ROLE_LABELS } from '@powerlifting/types'
import { SegmentedControl } from '@expo/ui/community/segmented-control'
import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, useColorScheme, View, type TextStyle, type ViewStyle } from 'react-native'
import { ApiError } from '@/api/http'
import { fetchProfile, type PublicProfile } from '@/domains/profiles/profiles'
import { ProfileTrainingView, type ProfileTrainingTab } from './profile-training-view'
import { PublicVideosSection } from './public-videos-section'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors, type ThemeColors } from '@/theme/colors'
import { ProfileAvatar, TagPill, VisibilityPill, federationSummaryLine } from './profile-card'

export interface PublicProfileViewProps {
  nickname: string
  onTitleChange?: (title: string | null) => void
}

type PublicProfileStatus = 'loading' | 'not-found' | 'error' | 'ready'

function formatWeight(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '--'
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

function formatScore(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(1) : '--'
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function roleLabel(role: string): string {
  const known = (ROLE_LABELS as Record<string, string>)[role]
  return known ?? role
}

interface MetricCellProps {
  label: string
  value: string
  unit: string
  colors: ThemeColors
}

function MetricCell({ label, value, unit, colors }: MetricCellProps) {
  return (
    <View
      style={{
        width: '48%',
        flexGrow: 1,
        borderRadius: 12,
        backgroundColor: colors.bgElevated,
        padding: 10,
        alignItems: 'center',
        gap: 2,
      }}
    >
      <Text
        style={{
          color: colors.textSecondary,
          fontSize: 11,
          fontWeight: '600',
          textTransform: 'uppercase',
        }}
      >
        {label}
      </Text>
      <Text style={[{ color: colors.textPrimary, fontSize: 18, fontWeight: '700' }, tabularNums]}>{value}</Text>
      <Text style={{ color: colors.textMuted, fontSize: 11 }}>{unit}</Text>
    </View>
  )
}

const CENTERED_STYLE: ViewStyle = {
  flex: 1,
  alignItems: 'center',
  justifyContent: 'center',
  gap: 10,
  padding: 24,
}

export function PublicProfileView({ nickname, onTitleChange }: PublicProfileViewProps) {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const [profile, setProfile] = useState<PublicProfile | null>(null)
  const [status, setStatus] = useState<PublicProfileStatus>('loading')
  const [attempt, setAttempt] = useState(0)
  const [section, setSection] = useState<'profile' | ProfileTrainingTab>('profile')

  useEffect(() => {
    const controller = new AbortController()
    fetchProfile(nickname, controller.signal)
      .then(next => {
        if (controller.signal.aborted) return
        setProfile(next)
        setStatus('ready')
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return
        if (err instanceof ApiError && err.status === 404) {
          setStatus('not-found')
          return
        }
        setStatus('error')
      })
    return () => controller.abort()
  }, [nickname, attempt])

  useEffect(() => {
    onTitleChange?.(profile?.display_name ?? null)
  }, [profile, onTitleChange])

  const sessionsPublic = profile?.sessions_public === true
  const analysisAvailable = sessionsPublic && profile?.public_training_summary_enabled === true

  const sectionTabs = useMemo(() => {
    const tabs: { value: 'profile' | ProfileTrainingTab; label: string }[] = [
      { value: 'profile', label: t('nav.profile') },
    ]
    if (sessionsPublic) tabs.push({ value: 'sessions', label: t('publicProfile.sessions') })
    if (analysisAvailable) tabs.push({ value: 'analysis', label: t('publicProfile.analysis') })
    return tabs
  }, [sessionsPublic, analysisAvailable])

  if (status === 'loading') {
    return (
      <View style={{ ...CENTERED_STYLE, backgroundColor: colors.bgBase }}>
        <ActivityIndicator color={colors.accent} />
        <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
      </View>
    )
  }

  if (status === 'not-found') {
    return (
      <View style={{ ...CENTERED_STYLE, backgroundColor: colors.bgBase }}>
        <Text style={{ color: colors.textPrimary, fontSize: 18, fontWeight: '700' }}>
          {t('publicProfile.notFound')}
        </Text>
        <Text style={{ color: colors.textSecondary, fontSize: 14, textAlign: 'center' }}>
          {t('publicProfile.notFoundHint')}
        </Text>
      </View>
    )
  }

  if (status === 'error' || !profile) {
    return (
      <View style={{ ...CENTERED_STYLE, backgroundColor: colors.bgBase }}>
        <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: '600' }}>{t('common.error')}</Text>
        <Pressable
          onPress={() => {
            setStatus('loading')
            setProfile(null)
            setAttempt(value => value + 1)
          }}
          accessibilityRole="button"
          style={({ pressed }) => ({
            minHeight: 48,
            justifyContent: 'center',
            paddingHorizontal: 20,
            borderRadius: 12,
            backgroundColor: colors.accent,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <Text style={{ color: colors.onAccent, fontWeight: '700' }}>{t('common.retry')}</Text>
        </Pressable>
      </View>
    )
  }

  const summary = profile.summary
  const showSummary = profile.public_training_summary_enabled && Boolean(summary)
  const videos = profile.lift_videos ?? []
  const cardStyle = {
    padding: 16,
    borderRadius: 12,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 12,
  }
  const sectionStyle: TextStyle = { fontSize: 15, fontWeight: '700', color: colors.textPrimary }
  const fieldLabelStyle: TextStyle = {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
  }

  const activeIndex = Math.max(0, sectionTabs.findIndex(tab => tab.value === section))

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bgBase }}
      contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}
      contentInsetAdjustmentBehavior="automatic"
    >
      <View style={cardStyle}>
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
          <ProfileAvatar name={profile.display_name} avatarUrl={profile.avatar_url} size={72} />
          <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
            <Text style={{ color: colors.textPrimary, fontSize: 20, fontWeight: '700' }}>
              {profile.display_name}
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>@{profile.nickname}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <VisibilityPill value={profile.profile_visibility} colors={colors} />
              {(profile.roles ?? []).map(role => (
                <TagPill key={role} label={roleLabel(role)} colors={colors} />
              ))}
              {profile.sex ? <TagPill label={capitalize(profile.sex)} colors={colors} /> : null}
            </View>
            <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
              {federationSummaryLine(profile.federation, profile.practicing_for, profile.weight_class_kg)}
            </Text>
          </View>
        </View>
        {profile.bio ? (
          <View style={{ gap: 4 }}>
            <Text style={fieldLabelStyle}>{t('publicProfile.bio')}</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{profile.bio}</Text>
          </View>
        ) : null}
        {profile.tags.length > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
            {profile.tags.map(tag => (
              <TagPill key={tag} label={tag} colors={colors} />
            ))}
          </View>
        ) : null}
      </View>

      {sectionTabs.length > 1 ? (
        <SegmentedControl
          values={sectionTabs.map(tab => tab.label)}
          selectedIndex={activeIndex}
          tintColor={colors.accent}
          appearance={colorScheme === 'dark' ? 'dark' : 'light'}
          onChange={event => {
            const next = sectionTabs[event.nativeEvent.selectedSegmentIndex]
            if (next) setSection(next.value)
          }}
          testID='profile-sections'
        />
      ) : null}

      {section !== 'profile' ? (
        <ProfileTrainingView
          athlete={profile.athlete_pk}
          tab={section}
          analysisAvailable={analysisAvailable}
          colors={colors}
        />
      ) : null}

      {section === 'profile' && showSummary && summary ? (
        <View style={cardStyle}>
          <Text style={sectionStyle}>{t('publicProfile.publicSummary')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <MetricCell
              label={t('publicProfile.squat')}
              value={formatWeight(summary.squat_kg)}
              unit="kg"
              colors={colors}
            />
            <MetricCell
              label={t('publicProfile.bench')}
              value={formatWeight(summary.bench_kg)}
              unit="kg"
              colors={colors}
            />
            <MetricCell
              label={t('publicProfile.deadlift')}
              value={formatWeight(summary.deadlift_kg)}
              unit="kg"
              colors={colors}
            />
            <MetricCell
              label={t('publicProfile.total')}
              value={formatWeight(summary.total_kg)}
              unit="kg"
              colors={colors}
            />
            <MetricCell
              label={t('publicProfile.bodyweight')}
              value={formatWeight(summary.bodyweight_kg)}
              unit="kg"
              colors={colors}
            />
            <MetricCell
              label={t('publicProfile.dots')}
              value={formatScore(summary.dots)}
              unit="pts"
              colors={colors}
            />
          </View>
        </View>
      ) : null}

      {section === 'profile' && videos.length > 0 ? (
        <PublicVideosSection videos={videos} athletePk={profile.athlete_pk} />
      ) : null}
    </ScrollView>
  )
}
