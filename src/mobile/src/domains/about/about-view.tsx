import { useState } from 'react'
import { Collapsible, Column, Host, RNHostView } from '@expo/ui'
import { ScrollView, Text as RNText, useColorScheme, View } from 'react-native'
import { AppIcon } from '@/ui/app-icon'
import { SurfaceCard } from '@/ui/surface-card'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors, type ThemeColors } from '@/theme/colors'
import { CAPTURED_DATA_ITEMS } from './captured-data'
import {
  FORMULA_FAMILIES,
  formulasByFamily,
  type FormulaDescription,
  type FormulaFamily,
} from './formula-data'

interface SectionHeadingProps {
  title: string
  colors: ThemeColors
}

function SectionHeading({ title, colors }: SectionHeadingProps) {
  return <RNText style={{ color: colors.textPrimary, fontSize: 20, fontWeight: '700' }}>{title}</RNText>
}

interface DividerProps {
  colors: ThemeColors
}

function Divider({ colors }: DividerProps) {
  return <View style={{ height: 1, backgroundColor: colors.borderSubtle }} />
}

interface CalloutBannerProps {
  icon: 'shield.fill' | 'info.circle.fill'
  iconAndroid: 'shield' | 'info'
  title: string
  body: string
  colors: ThemeColors
}

function CalloutBanner({ icon, iconAndroid, title, body, colors }: CalloutBannerProps) {
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: 12,
        borderRadius: 12,
        borderCurve: 'continuous',
        backgroundColor: colors.accentBlueDim,
        padding: 14,
      }}
    >
      <View style={{ width: 3, borderRadius: 2, backgroundColor: colors.accent }} />
      <AppIcon ios={icon} android={iconAndroid} size={18} color={colors.accent} />
      <View style={{ flex: 1, gap: 4 }}>
        <RNText style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{title}</RNText>
        <RNText style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>{body}</RNText>
      </View>
    </View>
  )
}

interface BuiltCardProps {
  icon: 'bolt.fill' | 'sparkles'
  title: string
  body: string
  colors: ThemeColors
}

function BuiltCard({ icon, title, body, colors }: BuiltCardProps) {
  return (
    <SurfaceCard style={{ gap: 10 }}>
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 18,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.accentBlueDim,
        }}
      >
        <AppIcon ios={icon} android={icon === 'bolt.fill' ? 'bolt' : 'auto_awesome'} size={18} color={colors.accent} />
      </View>
      <RNText style={{ color: colors.textPrimary, fontSize: 15, fontWeight: '700' }}>{title}</RNText>
      <RNText style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>{body}</RNText>
    </SurfaceCard>
  )
}

interface FormulaBlockProps {
  formula: FormulaDescription
  colors: ThemeColors
  open: boolean
  onToggle: () => void
}

function FormulaBlock({ formula, colors, open, onToggle }: FormulaBlockProps) {
  const colorScheme = useColorScheme()
  return (
    <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
      <Collapsible
        isOpen={open}
        onOpenChange={onToggle}
        label={formula.title}
        labelStyle={{ fontSize: 14, fontWeight: '600', color: colors.textPrimary }}
      >
        <Column spacing={12}>
          <RNHostView>
            <RNText style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>{formula.summary}</RNText>
          </RNHostView>
          <RNHostView>
            <View
              style={{
                borderRadius: 10,
                borderCurve: 'continuous',
                backgroundColor: colors.bgElevated,
                borderLeftWidth: 3,
                borderLeftColor: colors.accent,
                padding: 12,
              }}
            >
              <RNText
                selectable
                style={{ color: colors.textPrimary, fontSize: 12, lineHeight: 18, fontFamily: 'Courier' }}
              >
                {formula.formula}
              </RNText>
            </View>
          </RNHostView>
          <RNHostView>
            <View style={{ gap: 6 }}>
              <RNText style={{ color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' }}>
                {t('about.variables')}
              </RNText>
              {formula.variables.map(variable => (
                <View key={variable.name} style={{ gap: 2 }}>
                  <RNText style={{ color: colors.textPrimary, fontSize: 13, fontWeight: '700' }}>{variable.name}</RNText>
                  <RNText style={{ color: colors.textSecondary, fontSize: 12, lineHeight: 17 }}>
                    {variable.description}
                  </RNText>
                </View>
              ))}
            </View>
          </RNHostView>
          {formula.thresholds ? (
            <RNHostView>
              <View style={{ gap: 6 }}>
                <RNText
                  style={{ color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' }}
                >
                  {t('about.thresholds')}
                </RNText>
                {formula.thresholds.map(threshold => (
                  <View key={threshold.label} style={{ gap: 2 }}>
                    <RNText style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>{threshold.label}</RNText>
                    <RNText style={{ color: colors.textSecondary, fontSize: 12, lineHeight: 17 }}>
                      {`${threshold.value}${threshold.flag ? ` — ${threshold.flag}` : ''}`}
                    </RNText>
                  </View>
                ))}
              </View>
            </RNHostView>
          ) : null}
        </Column>
      </Collapsible>
    </Host>
  )
}

interface FamilySectionProps {
  family: FormulaFamily
  titleKey: StringKey
  colors: ThemeColors
}

function FamilySection({ family, titleKey, colors }: FamilySectionProps) {
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({})
  const formulas = formulasByFamily(family)

  return (
    <View style={{ gap: 10 }}>
      <RNText style={{ color: colors.textSecondary, fontSize: 13, fontWeight: '700', textTransform: 'uppercase' }}>
        {t(titleKey)}
      </RNText>
      <SurfaceCard style={{ paddingVertical: 4, gap: 0 }} testID={`about-formulas-${family}`}>
        {formulas.map(formula => (
          <FormulaBlock
            key={formula.id}
            formula={formula}
            colors={colors}
            open={openIds[formula.id] ?? false}
            onToggle={() =>
              setOpenIds(previous => ({ ...previous, [formula.id]: !(previous[formula.id] ?? false) }))
            }
          />
        ))}
      </SurfaceCard>
    </View>
  )
}

export function AboutView() {
  const colors = useThemeColors()

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bgBase }}
      contentContainerStyle={{ padding: 16, gap: 20, paddingBottom: 48 }}
      contentInsetAdjustmentBehavior='automatic'
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <AppIcon ios='waveform.path.ecg' android='monitoring' size={28} color={colors.accent} />
        <RNText style={{ color: colors.textPrimary, fontSize: 15, fontWeight: '700' }}>NoLift</RNText>
      </View>

      <RNText style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 21 }}>{t('about.intro')}</RNText>

      <CalloutBanner
        icon='shield.fill'
        iconAndroid='shield'
        title={t('about.signalOverFriction')}
        body={t('about.signalOverFrictionBody')}
        colors={colors}
      />

      <Divider colors={colors} />

      <View style={{ gap: 10 }}>
        <SectionHeading title={t('about.howBuilt')} colors={colors} />
        <BuiltCard
          icon='bolt.fill'
          title={t('about.statisticalEngine')}
          body={t('about.statisticalEngineBody')}
          colors={colors}
        />
        <BuiltCard
          icon='sparkles'
          title={t('about.aiReasoningLayer')}
          body={t('about.aiReasoningBody')}
          colors={colors}
        />
      </View>

      <Divider colors={colors} />

      <View style={{ gap: 10 }}>
        <SectionHeading title={t('about.methodology')} colors={colors} />
        <RNText style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 21 }}>
          {t('about.methodologyIntro')}
        </RNText>
        <CalloutBanner
          icon='info.circle.fill'
          iconAndroid='info'
          title={t('about.dateWindowsTitle')}
          body={t('about.dateWindowsBody')}
          colors={colors}
        />
      </View>

      {FORMULA_FAMILIES.map(family => (
        <FamilySection key={family.id} family={family.id} titleKey={family.titleKey} colors={colors} />
      ))}

      <Divider colors={colors} />

      <View style={{ gap: 10 }}>
        <SectionHeading title={t('about.limitations')} colors={colors} />
        <RNText style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 21 }}>
          {t('about.limitationsIntro')}
        </RNText>
        {ABOUT_LIMITATIONS.map(item => (
          <SurfaceCard key={item.title} style={{ gap: 4 }}>
            <RNText style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '600' }}>{item.title}</RNText>
            <RNText style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>{item.body}</RNText>
          </SurfaceCard>
        ))}
      </View>

      <Divider colors={colors} />

      <View style={{ gap: 10 }}>
        <SectionHeading title={t('about.roadmap')} colors={colors} />
        <RNText style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 21 }}>{t('about.roadmapIntro')}</RNText>
        {ABOUT_ROADMAP.map(item => (
          <SurfaceCard key={item.title} style={{ gap: 4 }}>
            <RNText style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '600' }}>{item.title}</RNText>
            <RNText style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>{item.body}</RNText>
          </SurfaceCard>
        ))}
      </View>

      <Divider colors={colors} />

      <View style={{ gap: 10 }}>
        <SectionHeading title={t('about.dataCaptured')} colors={colors} />
        <RNText style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 21 }}>
          {t('about.dataCapturedIntro')}
        </RNText>
        {CAPTURED_DATA_ITEMS.map(item => (
          <SurfaceCard key={item.title} style={{ gap: 4 }} testID={`about-data-${item.title}`}>
            <RNText style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '600' }}>{item.title}</RNText>
            <RNText style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>{item.description}</RNText>
          </SurfaceCard>
        ))}
      </View>

      <RNText
        style={{ color: colors.textMuted, fontSize: 12, lineHeight: 18, textAlign: 'center', paddingBottom: 16 }}
      >
        {t('about.footer')}
      </RNText>
    </ScrollView>
  )
}

const ABOUT_LIMITATIONS: { title: string; body: string }[] = [
  {
    title: 'Chronobiology',
    body:
      'Training typically happens in the evening; meets typically run in the morning. The model does not adjust e1RM or readiness for time-of-day performance differences or for meet-flight timing.',
  },
  {
    title: 'Supplementation',
    body:
      'Supplement stacks and doses are stored and summarized for program evaluation, but they are still too coarse to drive mathematical formulas. The planned Examine.com integration will map each item to its evidence base before exposing it to the models.',
  },
  {
    title: 'Diet and sleep granularity',
    body:
      'Calories, macros, sleep, and water are tracked as averages per note window — never per meal or per night — because that level of logging is untenable in real training. Future Examine.com-backed reasoning will interpret these averages against progress and fatigue signals.',
  },
  {
    title: 'Biometric precision',
    body:
      'While we capture limb lengths, this data is currently NOT accounted for in the rigid fatigue profile formulas. It is passed to the AI as context, meaning fatigue index values lack this granularity, and its existence during evaluations is at the discretion of the AI reasoning layer.',
  },
  {
    title: 'No video analysis',
    body:
      'Bar path, rep consistency, and technical regressions are not captured. Velocity loss is inferred indirectly from RPE and failed-set patterns. Computer vision is out of scope for cost and complexity reasons.',
  },
  {
    title: 'Single-athlete scope',
    body:
      'Every calibration, phase definition, and attempt-selection default is tuned for one athlete. Population-level normalization (age, sex-curves, federation norms) is a separate roadmap item, not a current feature.',
  },
]

const ABOUT_ROADMAP: { title: string; body: string }[] = [
  {
    title: 'Excel workout import',
    body:
      'Upload a filled training log (Excel) and get the same statistical and AI analysis the portal runs on natively-entered data. Targets athletes who track in spreadsheets and don\'t want to re-enter history to get access to the analytics.',
  },
  {
    title: 'Excel program import',
    body:
      'Upload a program spreadsheet (phases, session templates, per-day exercises) to set up a new block without manual entry. Pairs with the workout import so a full block can be set up and filled in one pass.',
  },
  {
    title: 'Examine.com supplements',
    body:
      'Evidence-backed supplement reasoning. Map each logged supplement against Examine.com\'s research base, then let the AI tools factor the substantiated effects (on fatigue, recovery, or progress) into their interpretation instead of inferring from raw names.',
  },
  {
    title: 'Examine.com nutrition',
    body:
      'Evidence-backed macro / sleep / water reasoning. Same approach as supplements — use published research to translate average calorie, macro, sleep, and water trends into concrete effects on progress and fatigue, rather than leaving them to guesswork.',
  },
  {
    title: 'OpenPowerlifting',
    body:
      'Comparative benchmarking. Score readiness and projected totals against regional, national, and global populations over recent years, filtered by federation, weight class, age, and sex.',
  },
  {
    title: 'Demographics',
    body:
      'Age and sex normalization. Adjust e1RM and DOTS trajectories against age-graded performance curves and sex-specific recovery profiles, so year-over-year comparisons don\'t reward or penalize aging.',
  },
  {
    title: 'In-session adjustments',
    body:
      'Mid-session corrections. Suggest load or set changes during a session based on acute fatigue, failed sets, or injury flags — rather than waiting until the next block evaluation to react.',
  },
]
