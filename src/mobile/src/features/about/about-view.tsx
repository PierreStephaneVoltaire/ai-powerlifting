import { ScrollView, Text, View } from 'react-native'
import type { ReactNode } from 'react'
import { t } from '@/i18n/strings'
import { useThemeColors, type ThemeColors } from '@/theme/colors'
import {
  ABOUT_DATA_INTRO,
  ABOUT_DATA_ITEMS,
  ABOUT_FOOTER,
  ABOUT_HOW_BUILT_INTRO,
  ABOUT_HOW_BUILT_LAYERS,
  ABOUT_LIMITATIONS,
  ABOUT_LIMITATIONS_INTRO,
  ABOUT_METHODOLOGY,
  ABOUT_ROADMAP,
  ABOUT_SIGNAL_OVER_FRICTION,
  ABOUT_THRESHOLDS_NOTE,
  ABOUT_WHAT_THIS_IS,
  type AboutContentItem,
} from './about-content'

interface SectionProps {
  heading: string
  colors: ThemeColors
  children: ReactNode
}

function Section({ heading, colors, children }: SectionProps) {
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: colors.textPrimary, fontSize: 18, fontWeight: '700' }}>{heading}</Text>
      {children}
    </View>
  )
}

function BodyText({ body, colors }: { body: string; colors: ThemeColors }) {
  return <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 21 }}>{body}</Text>
}

function ContentCard({ item, colors }: { item: AboutContentItem; colors: ThemeColors }) {
  return (
    <View
      style={{
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        backgroundColor: colors.bgSurface,
        gap: 4,
      }}
    >
      <Text style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '600' }}>{item.title}</Text>
      <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>{item.body}</Text>
    </View>
  )
}

function Callout({ heading, body, colors }: { heading: string; body: string; colors: ThemeColors }) {
  return (
    <View
      style={{
        padding: 12,
        borderRadius: 12,
        backgroundColor: colors.accentBlueDim,
        gap: 4,
      }}
    >
      <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{heading}</Text>
      <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>{body}</Text>
    </View>
  )
}

function Divider({ colors }: { colors: ThemeColors }) {
  return <View style={{ height: 1, backgroundColor: colors.borderSubtle }} />
}

export function AboutView() {
  const colors = useThemeColors()

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bgBase }}
      contentContainerStyle={{ padding: 16, gap: 20, paddingBottom: 48 }}
      contentInsetAdjustmentBehavior="automatic"
    >
      <View style={{ gap: 6 }}>
        <Text style={{ color: colors.textPrimary, fontSize: 24, fontWeight: '800' }}>{t('about.title')}</Text>
        <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 20 }}>{t('about.description')}</Text>
      </View>

      <Divider colors={colors} />

      <View style={{ gap: 10 }}>
        <BodyText body={ABOUT_WHAT_THIS_IS} colors={colors} />
        <Callout heading={t('about.signalOverFriction')} body={ABOUT_SIGNAL_OVER_FRICTION} colors={colors} />
      </View>

      <Divider colors={colors} />

      <Section heading={t('about.howBuilt')} colors={colors}>
        <BodyText body={ABOUT_HOW_BUILT_INTRO} colors={colors} />
        {ABOUT_HOW_BUILT_LAYERS.map(layer => (
          <ContentCard key={layer.title} item={layer} colors={colors} />
        ))}
      </Section>

      <Divider colors={colors} />

      <Section heading={t('about.methodology')} colors={colors}>
        <BodyText body={ABOUT_METHODOLOGY} colors={colors} />
        <Callout heading={t('about.thresholds')} body={ABOUT_THRESHOLDS_NOTE} colors={colors} />
      </Section>

      <Divider colors={colors} />

      <Section heading={t('about.limitations')} colors={colors}>
        <BodyText body={ABOUT_LIMITATIONS_INTRO} colors={colors} />
        {ABOUT_LIMITATIONS.map(item => (
          <ContentCard key={item.title} item={item} colors={colors} />
        ))}
      </Section>

      <Divider colors={colors} />

      <Section heading={t('about.roadmap')} colors={colors}>
        {ABOUT_ROADMAP.map(item => (
          <ContentCard key={item.title} item={item} colors={colors} />
        ))}
      </Section>

      <Divider colors={colors} />

      <Section heading={t('about.dataCaptured')} colors={colors}>
        <BodyText body={ABOUT_DATA_INTRO} colors={colors} />
        {ABOUT_DATA_ITEMS.map(item => (
          <ContentCard key={item.title} item={item} colors={colors} />
        ))}
      </Section>

      <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: 'center', lineHeight: 18 }}>
        {ABOUT_FOOTER}
      </Text>
    </ScrollView>
  )
}