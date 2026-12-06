import { GlassContainer } from 'expo-glass-effect'
import { Host, List, ListItem, RNHostView } from '@expo/ui'
import { router } from 'expo-router'
import { Pressable, ScrollView, Text, useColorScheme, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { AppIcon } from '@/ui/app-icon'
import { GlassSurface } from '@/ui/glass-surface'
import { SurfaceCard } from '@/ui/surface-card'
import { useSession } from '@/domains/auth'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors, type ThemeColors } from '@/theme/colors'

interface ExampleLiftRow {
  lift: 'squat' | 'bench' | 'deadlift'
  e1rm: string
  first: string
  second: string
  third: string
}

const EXAMPLE_LIFTS: ExampleLiftRow[] = [
  { lift: 'squat', e1rm: '212.5', first: '195.0', second: '205.0', third: '210.0' },
  { lift: 'bench', e1rm: '140.0', first: '127.5', second: '135.0', third: '137.5' },
  { lift: 'deadlift', e1rm: '250.0', first: '227.5', second: '240.0', third: '247.5' },
]

const EXAMPLE_CONTEXT = '83 kg · Raw · BW 82.6 kg'

const HIGHLIGHTS = [
  {
    key: 'meet',
    ios: 'calendar',
    android: 'calendar_month',
    titleKey: 'landing.featureMeetTitle',
    bodyKey: 'landing.featureMeetBody',
  },
  {
    key: 'log',
    ios: 'dumbbell.fill',
    android: 'fitness_center',
    titleKey: 'landing.featureLogTitle',
    bodyKey: 'landing.featureLogBody',
  },
  {
    key: 'peak',
    ios: 'chart.line.uptrend.xyaxis',
    android: 'trending_up',
    titleKey: 'landing.featurePeakTitle',
    bodyKey: 'landing.featurePeakBody',
  },
  {
    key: 'share',
    ios: 'person.2.fill',
    android: 'group',
    titleKey: 'landing.featureShareTitle',
    bodyKey: 'landing.featureShareBody',
  },
] as const

interface BrandHeroProps {
  colors: ThemeColors
}

function BrandHero({ colors }: BrandHeroProps) {
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: 10,
            borderCurve: 'continuous',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.accentBlueDim,
          }}
        >
          <AppIcon ios='waveform.path.ecg' android='monitoring' size={20} color={colors.accent} weight='semibold' />
        </View>
        <Text style={{ color: colors.textPrimary, fontSize: 15, fontWeight: '700' }}>NoLift</Text>
      </View>
      <Text style={{ color: colors.textPrimary, fontSize: 34, fontWeight: '800', lineHeight: 38 }}>
        {t('landing.title')}
      </Text>
      <Text style={{ color: colors.textSecondary, fontSize: 16, lineHeight: 23 }}>{t('landing.subtitle')}</Text>
    </View>
  )
}

interface CtaRowProps {
  colors: ThemeColors
}

function CtaRow({ colors }: CtaRowProps) {
  const { signUp } = useSession()

  return (
    <GlassContainer style={{ flexDirection: 'row', gap: 10 }}>
      <Pressable
        accessibilityRole='button'
        onPress={() => void signUp()}
        style={({ pressed }) => ({
          flex: 1,
          minHeight: 48,
          borderRadius: 12,
          borderCurve: 'continuous',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.accent,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Text style={{ color: colors.onAccent, fontSize: 15, fontWeight: '700' }}>{t('nav.signUp')}</Text>
      </Pressable>
      <GlassSurface variant='clear' interactive style={{ flex: 1, minHeight: 48, borderRadius: 12 }}>
        <Pressable
          accessibilityRole='button'
          onPress={() => router.push('/login')}
          style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ color: colors.textPrimary, fontSize: 15, fontWeight: '600' }}>{t('nav.signIn')}</Text>
        </Pressable>
      </GlassSurface>
    </GlassContainer>
  )
}

interface TargetEntryCardProps {
  colors: ThemeColors
}

function TargetEntryCard({ colors }: TargetEntryCardProps) {
  const liftLabel = (lift: ExampleLiftRow['lift']) =>
    lift === 'squat' ? t('publicProfile.squat') : lift === 'bench' ? t('publicProfile.bench') : t('publicProfile.deadlift')
  const liftColor = (lift: ExampleLiftRow['lift']) =>
    lift === 'squat' ? colors.liftSquat : lift === 'bench' ? colors.liftBench : colors.liftDeadlift
  const columnWidth = { flex: 1 } as const

  return (
    <SurfaceCard style={{ padding: 0 }} testID='landing-target-entry'>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          paddingHorizontal: 16,
          paddingVertical: 12,
          borderBottomWidth: 1,
          borderBottomColor: colors.borderSubtle,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '600' }}>{t('landing.targetEntry')}</Text>
          <View
            style={{
              backgroundColor: colors.bgElevated,
              borderRadius: 999,
              paddingHorizontal: 8,
              paddingVertical: 3,
            }}
          >
            <Text style={{ color: colors.textSecondary, fontSize: 11, fontWeight: '600' }}>{t('landing.example')}</Text>
          </View>
        </View>
        <Text style={[{ color: colors.textMuted, fontSize: 12 }, tabularNums]}>{EXAMPLE_CONTEXT}</Text>
      </View>

      <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6, flexDirection: 'row', gap: 8 }}>
        <Text style={[{ flex: 1.4, color: colors.textMuted, fontSize: 11, fontWeight: '600' }]}>{t('landing.liftColumn')}</Text>
        <Text style={[columnWidth, { color: colors.textMuted, fontSize: 11, fontWeight: '600', textAlign: 'right' }]}>
          e1RM
        </Text>
        <Text style={[columnWidth, { color: colors.textMuted, fontSize: 11, fontWeight: '600', textAlign: 'right' }]}>
          {t('landing.firstAttempt')}
        </Text>
        <Text style={[columnWidth, { color: colors.textMuted, fontSize: 11, fontWeight: '600', textAlign: 'right' }]}>
          {t('landing.secondAttempt')}
        </Text>
        <Text style={[columnWidth, { color: colors.textMuted, fontSize: 11, fontWeight: '600', textAlign: 'right' }]}>
          {t('landing.thirdAttempt')}
        </Text>
      </View>

      {EXAMPLE_LIFTS.map(row => (
        <View
          key={row.lift}
          style={{ paddingHorizontal: 16, paddingVertical: 7, flexDirection: 'row', gap: 8, alignItems: 'center' }}
        >
          <View style={{ flex: 1.4, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: liftColor(row.lift) }} />
            <Text style={{ color: colors.textPrimary, fontSize: 13, fontWeight: '600' }}>{liftLabel(row.lift)}</Text>
          </View>
          <Text style={[columnWidth, { color: colors.textSecondary, fontSize: 13, textAlign: 'right' }, tabularNums]}>
            {row.e1rm}
          </Text>
          <Text style={[columnWidth, { color: colors.textSecondary, fontSize: 13, textAlign: 'right' }, tabularNums]}>
            {row.first}
          </Text>
          <Text style={[columnWidth, { color: colors.textSecondary, fontSize: 13, textAlign: 'right' }, tabularNums]}>
            {row.second}
          </Text>
          <Text style={[columnWidth, { color: colors.accent, fontSize: 13, fontWeight: '700', textAlign: 'right' }, tabularNums]}>
            {row.third}
          </Text>
        </View>
      ))}

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          paddingHorizontal: 16,
          paddingVertical: 10,
          borderTopWidth: 1,
          borderTopColor: colors.borderSubtle,
          backgroundColor: colors.bgElevated,
          borderBottomLeftRadius: 16,
          borderBottomRightRadius: 16,
        }}
      >
        <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
          {t('landing.plannedTotal')}{' '}
          <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>595.0 kg</Text>
        </Text>
        <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
          {t('landing.dots')} <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>402.8</Text>
        </Text>
        <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
          {t('landing.readiness')} <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>84 / 100</Text>
        </Text>
      </View>
    </SurfaceCard>
  )
}

interface SearchPillProps {
  colors: ThemeColors
}

function SearchPill({ colors }: SearchPillProps) {
  return (
    <GlassSurface variant='clear' interactive style={{ borderRadius: 999 }}>
      <Pressable
        accessibilityRole='button'
        accessibilityLabel={t('landing.searchPlaceholder')}
        onPress={() => router.push('/profiles')}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          minHeight: 48,
          paddingHorizontal: 16,
        }}
      >
        <AppIcon ios='magnifyingglass' android='search' size={16} color={colors.textSecondary} />
        <Text numberOfLines={1} style={{ flex: 1, color: colors.textSecondary, fontSize: 14 }}>
          {t('landing.searchPlaceholder')}
        </Text>
        <AppIcon ios='chevron.right' android='chevron_right' size={14} color={colors.textMuted} />
      </Pressable>
    </GlassSurface>
  )
}

interface HighlightsCardProps {
  colors: ThemeColors
}

function HighlightsCard({ colors }: HighlightsCardProps) {
  return (
    <SurfaceCard style={{ paddingVertical: 4 }} testID='landing-highlights'>
      {HIGHLIGHTS.map((item, index) => (
        <View key={item.key}>
          {index > 0 ? <View style={{ height: 1, backgroundColor: colors.borderSubtle }} /> : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12 }}>
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.accentBlueDim,
              }}
            >
              <AppIcon ios={item.ios} android={item.android} size={16} color={colors.accent} />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '600' }}>{t(item.titleKey)}</Text>
              <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>{t(item.bodyKey)}</Text>
            </View>
          </View>
        </View>
      ))}
    </SurfaceCard>
  )
}

export function LandingView() {
  const colors = useThemeColors()
  const insets = useSafeAreaInsets()
  const colorScheme = useColorScheme() ?? undefined

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bgBase }}
      contentContainerStyle={{
        paddingTop: insets.top + 16,
        paddingHorizontal: 16,
        paddingBottom: 48,
        gap: 24,
      }}
      contentInsetAdjustmentBehavior='never'
    >
      <BrandHero colors={colors} />
      <View style={{ gap: 10 }}>
        <CtaRow colors={colors} />
        <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 17 }}>{t('landing.privacyNote')}</Text>
      </View>

      <TargetEntryCard colors={colors} />

      <View style={{ gap: 10 }}>
        <Text style={{ color: colors.textPrimary, fontSize: 20, fontWeight: '700' }}>{t('landing.findLifters')}</Text>
        <SearchPill colors={colors} />
      </View>

      <View style={{ gap: 10 }}>
        <Text style={{ color: colors.textPrimary, fontSize: 20, fontWeight: '700' }}>{t('landing.tagline')}</Text>
        <HighlightsCard colors={colors} />
      </View>

      <Host colorScheme={colorScheme} matchContents>
        <List testID='landing-about-row'>
          <ListItem
            testID='landing-about-item'
            onPress={() => router.push('/about')}
            leading={
              <RNHostView>
                <AppIcon ios='info.circle' android='info' size={18} color={colors.accent} />
              </RNHostView>
            }
            trailing={
              <RNHostView>
                <AppIcon ios='chevron.right' android='chevron_right' size={14} color={colors.textMuted} />
              </RNHostView>
            }
          >
            {t('landing.aboutRow')}
          </ListItem>
        </List>
      </Host>
    </ScrollView>
  )
}
