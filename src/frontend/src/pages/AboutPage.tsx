import {
  Stack,
  Title,
  Text,
  Paper,
  Group,
  List,
  ThemeIcon,
  Divider,
  Table,
  Accordion,
  Badge,
  Alert,
  Center,
  SimpleGrid,
  Container,
} from '@mantine/core'
import {
  Activity,
  BarChart3,
  TrendingUp,
  AlertTriangle,
  Zap,
  ShieldCheck,
  Globe,
  Database,
  Calculator,
  FileSpreadsheet,
  FlaskConical,
  Utensils,
  Info,
} from 'lucide-react'
import { FORMULA_DESCRIPTIONS, type FormulaFamily } from '@/constants/formulaDescriptions'
import { CAPTURED_DATA_ITEMS } from '@/constants/capturedData'
import { currentOrigin, usePageMeta, type PageMetaOptions } from '@/utils/pageMeta'

const FORMULA_FAMILY_ORDER: FormulaFamily[] = [
  'Strength & projection',
  'Fatigue & readiness',
  'Programming & specificity',
  'Competition scoring',
]

const FORMULA_FAMILIES = FORMULA_FAMILY_ORDER.map((family) => ({
  family,
  formulas: FORMULA_DESCRIPTIONS.filter((formula) => formula.family === family),
}))

export function aboutPageMeta(origin: string): PageMetaOptions {
  return {
    title: 'About — NoLift Powerlifting Meet-Prep Portal',
    description:
      'Methodology, mathematical formulas (e1RM, INOL, EWMA ACWR, Banister FFM, PRR calibration, readiness, DOTS, IPF GL), limitations, roadmap, and complete inventory of data collected in NoLift.',
    path: '/about',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'AboutPage',
      name: 'About the Peaking Portal — NoLift',
      url: `${origin}/about`,
      description:
        'Overview of NoLift powerlifting meet-prep methodology, mathematical formulas, limitations, roadmap, and captured training data domains.',
      mainEntity: {
        '@type': 'WebApplication',
        name: 'NoLift',
        url: `${origin}/`,
        applicationCategory: 'HealthApplication',
        operatingSystem: 'Web',
      },
      isBasedOn: `${origin}/openapi.json`,
    },
  }
}

export default function AboutPage() {
  usePageMeta(aboutPageMeta(currentOrigin()))

  return (
    <Container size="lg" px={0}>
      <Stack gap="xl">
        {/* Header Section */}
        <Stack gap="xs">
          <Group gap="sm">
            <Activity size={32} color="var(--mantine-color-blue-filled)" />
            <Title order={1}>About the Peaking Portal</Title>
          </Group>
          <Text size="lg" c="dimmed" maw={800}>
            A single-athlete portal for preparing powerlifting competitions. It quantifies
            readiness, peaking trajectory, and attempt selection from the data produced by
            actual training — not from generic templates or coaching heuristics. The
            current peaking layer also tracks projection calibration (PRR), volume
            landmarks, and specificity bands so the meet build stays tied to recent meet
            outcomes rather than stale assumptions.
          </Text>
        </Stack>

        <Divider />

        {/* What it is + How it's built */}
        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xl">
          <Stack gap="md">
            <Title order={2} size="h3">What this is</Title>
            <Text>
              A personal performance portal focused on one question: will the current block
              put the athlete on the platform ready to hit a planned total? It ingests
              planned and logged sessions (sets, reps, kilograms, RPE, failed sets), per-session
              bodyweight, pre-session wellness, competition attempts and results, per-lift style
              profiles, and athlete body metrics. From those, it computes e1RM trajectories,
              DOTS progression, fatigue dimensions, Banister form, weekly monotony/strain,
              decoupling, projection calibration, volume landmarks, specificity bands,
              taper quality, readiness, and attempt selection for the upcoming meet.
            </Text>
            <Alert icon={<ShieldCheck size={16} />} color="blue" title="Signal over friction">
              Per-meal macros, per-night sleep scores, continuous heart rate, and minute-level
              HRV are intentionally not required. The portal tracks averages and periodic
              snapshots (bodyweight per session, diet notes, RPE) because the signal in daily
              micro-tracking rarely justifies the logging burden for a working athlete.
            </Alert>
          </Stack>
          <Stack gap="md">
            <Title order={2} size="h3">How it&apos;s built</Title>
            <Text>
              The analysis runs in two layers:
            </Text>
            <List
              spacing="xs"
              size="sm"
              center
              icon={
                <ThemeIcon color="blue" size={20} radius="xl">
                  <Zap size={12} />
                </ThemeIcon>
              }
            >
              <List.Item>
                <b>Statistical engine.</b> Performance math: e1RM, DOTS, INOL, EWMA ACWR,
                current fatigue state, Theil-Sen progression with fit quality, diminishing-returns
                projection, PRR calibration, volume landmarks, specificity bands, attempt
                selection, and split readiness.
              </List.Item>
              <List.Item>
                <b>AI reasoning layer.</b> Seven focused entry points: fatigue-profile
                estimation; lift-profile review, rewrite, and stimulus estimation;
                accessory-to-lift correlation analysis; block-level program evaluation;
                accessory e1RM estimates; template evaluation; and spreadsheet import.
                Each is fed the relevant subset of the program and athlete data — nothing
                else.
              </List.Item>
            </List>
          </Stack>
        </SimpleGrid>

        <Divider />

        <Stack gap="lg">
          <Group gap="sm">
            <Calculator size={24} />
            <Title order={2}>Mathematical Methodology</Title>
          </Group>
          <Text>
            Every number surfaced in the portal comes from one of the formulas below.
            They fall into four families: <b>Strength &amp; projection</b> (DOTS, e1RM,
            Theil-Sen regression on effective weeks, diminishing-returns projection, fit
            quality), <b>Fatigue &amp; readiness</b> (phase-adjusted INOL, EWMA ACWR,
            current fatigue state, RPE drift, Banister fitness-fatigue, monotony/strain,
            decoupling, taper quality, readiness score),{' '}
            <b>Programming &amp; specificity</b> (specificity ratio, relative-intensity
            distribution, compliance, volume landmarks), and{' '}
            <b>Competition scoring</b> (attempt selection, total projection). Each card
            lists the exact formula, its variables, and the thresholds used to interpret
            output.
          </Text>
          <Alert icon={<Info size={16} />} color="blue" title="How date windows affect metrics">
            The selected week filter narrows window summaries such as exercise stats, INOL,
            RI distribution, and specificity. Current fatigue state, ACWR, Banister, readiness,
            and alerts use full history up to the selected end date. Monotony uses a denominator
            floor and display cap, Banister projections use normalized future load, specificity
            prefers primary-goal competitions, and readiness is split into training, external,
            and overall scores.
          </Alert>

          <Accordion variant="separated" radius="md" chevronPosition="left" data-testid="about-formulas">
            {FORMULA_FAMILIES.map(({ family, formulas }) => (
              <Accordion.Item key={family} value={family}>
                <Accordion.Control>
                  <Group gap="xs">
                    <Text fw={600} size="sm">{family}</Text>
                    <Badge size="xs" variant="light">{formulas.length}</Badge>
                  </Group>
                </Accordion.Control>
                <Accordion.Panel>
                  <Stack gap="md">
                    {formulas.map((f) => (
                      <Paper key={f.id} withBorder p="lg" radius="md">
                        <Stack gap="md">
                          <div>
                            <Title order={3} size="h4">{f.title}</Title>
                            <Text size="sm" c="dimmed" mt={4}>{f.summary}</Text>
                          </div>

                          <Paper withBorder p="md" style={{ borderLeft: '4px solid var(--accent-blue)', overflowX: 'auto' }}>
                            <Text ff="monospace" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '0.9rem' }}>
                              {f.formula}
                            </Text>
                          </Paper>

                          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                            <div>
                              <Text fw={600} size="xs" tt="uppercase" c="dimmed" mb={8}>Variables & Parameters</Text>
                              <Table fz="xs" style={{ tableLayout: 'fixed' }}>
                                <Table.Tbody>
                                  {f.variables.map((v) => (
                                    <Table.Tr key={v.name}>
                                      <Table.Td fw={700} w="35%" style={{ wordBreak: 'break-word' }}>{v.name}</Table.Td>
                                      <Table.Td style={{ wordBreak: 'break-word' }}>{v.description}</Table.Td>
                                    </Table.Tr>
                                  ))}
                                </Table.Tbody>
                              </Table>
                            </div>
                            {f.thresholds && (
                              <div>
                                <Text fw={600} size="xs" tt="uppercase" c="dimmed" mb={8}>Thresholds & Interpretation</Text>
                                <Stack gap={4}>
                                  {f.thresholds.map((t) => (
                                    <Group key={t.label} gap="xs">
                                      <Badge size="xs" variant="outline">{t.label}</Badge>
                                      <Text size="xs"><b>{t.value}</b>: {t.flag}</Text>
                                    </Group>
                                  ))}
                                </Stack>
                              </div>
                            )}
                          </SimpleGrid>
                        </Stack>
                      </Paper>
                    ))}
                  </Stack>
                </Accordion.Panel>
              </Accordion.Item>
            ))}
          </Accordion>
        </Stack>

        <Divider />

        {/* Imperfections & Context */}
        <Stack gap="md">
          <Group gap="sm">
            <AlertTriangle size={24} color="var(--mantine-color-yellow-filled)" />
            <Title order={2}>Known Imperfections & Limitations</Title>
          </Group>
          <Text>
            The portal is honest about what it does not measure. The list below is the current
            set of known blind spots — not a claim that any of them are unimportant.
          </Text>
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
            <Paper withBorder p="md">
              <Text fw={600} size="sm" mb={4}>Chronobiology</Text>
              <Text size="sm" c="dimmed">
                Training typically happens in the evening; meets typically run in the morning.
                The model does not adjust e1RM or readiness for time-of-day performance
                differences or for meet-flight timing.
              </Text>
            </Paper>
            <Paper withBorder p="md">
              <Text fw={600} size="sm" mb={4}>Supplementation</Text>
              <Text size="sm" c="dimmed">
                Supplement stacks and doses are stored and summarized for program evaluation,
                but they are still too coarse to drive mathematical formulas. The planned
                Examine.com integration will map each item to its evidence base before
                exposing it to the models.
              </Text>
            </Paper>
            <Paper withBorder p="md">
              <Text fw={600} size="sm" mb={4}>Diet and sleep granularity</Text>
              <Text size="sm" c="dimmed">
                Calories, macros, sleep, and water are tracked as averages per note window —
                never per meal or per night — because that level of logging is untenable in
                real training. Future Examine.com-backed reasoning will interpret these
                averages against progress and fatigue signals.
              </Text>
            </Paper>
            <Paper withBorder p="md">
              <Text fw={600} size="sm" mb={4}>Biometric precision</Text>
              <Text size="sm" c="dimmed">
                While we capture limb lengths, this data is currently NOT accounted for in the rigid
                fatigue profile formulas. It is passed to the AI as context, meaning fatigue index
                values lack this granularity, and its existence during evaluations is at the
                discretion of the AI reasoning layer.
              </Text>
            </Paper>
            <Paper withBorder p="md">
              <Text fw={600} size="sm" mb={4}>No video analysis</Text>
              <Text size="sm" c="dimmed">
                Bar path, rep consistency, and technical regressions are not captured. Velocity
                loss is inferred indirectly from RPE and failed-set patterns. Computer vision
                is out of scope for cost and complexity reasons.
              </Text>
            </Paper>
            <Paper withBorder p="md">
              <Text fw={600} size="sm" mb={4}>Single-athlete scope</Text>
              <Text size="sm" c="dimmed">
                Default formula weights and thresholds were tuned and walk-forward validated on a
                single lifter&apos;s 6-year training history. Generalization across other lifters
                will be validated as multi-lifter cohort data is collected. Population-level
                normalization (age, sex-curves, federation norms) is a separate roadmap item, not
                a current feature.
              </Text>
            </Paper>
          </SimpleGrid>
        </Stack>

        <Divider />

        {/* Future Roadmap */}
        <Stack gap="md">
          <Group gap="sm">
            <TrendingUp size={24} color="var(--mantine-color-green-filled)" />
            <Title order={2}>The Roadmap</Title>
          </Group>

          <Paper withBorder p="xl" bg="var(--mantine-color-blue-light)">
            <Stack gap="lg">
              <Group gap="lg" wrap="nowrap" align="flex-start">
                <Stack gap={4} align="center" miw={96}>
                  <FileSpreadsheet size={32} />
                  <Text size="xs" fw={700} ta="center">Excel workout import</Text>
                </Stack>
                <Text size="sm">
                  <b>Upload a filled training log</b> (Excel) and get the same statistical
                  and AI analysis the portal runs on natively-entered data. Targets athletes
                  who track in spreadsheets and don&apos;t want to re-enter history to get
                  access to the analytics.
                </Text>
              </Group>

              <Group gap="lg" wrap="nowrap" align="flex-start">
                <Stack gap={4} align="center" miw={96}>
                  <FileSpreadsheet size={32} />
                  <Text size="xs" fw={700} ta="center">Excel program import</Text>
                </Stack>
                <Text size="sm">
                  <b>Upload a program spreadsheet</b> (phases, session templates, per-day exercises)
                  to set up a new block without manual entry. Pairs with the workout import so a
                  full block can be set up and filled in one pass.
                </Text>
              </Group>

              <Group gap="lg" wrap="nowrap" align="flex-start">
                <Stack gap={4} align="center" miw={96}>
                  <FlaskConical size={32} />
                  <Text size="xs" fw={700} ta="center">Examine.com supplements</Text>
                </Stack>
                <Text size="sm">
                  <b>Evidence-backed supplement reasoning.</b> Map each logged supplement
                  against Examine.com&apos;s research base, then let the AI tools factor the
                  substantiated effects (on fatigue, recovery, or progress) into their
                  interpretation instead of inferring from raw names.
                </Text>
              </Group>

              <Group gap="lg" wrap="nowrap" align="flex-start">
                <Stack gap={4} align="center" miw={96}>
                  <Utensils size={32} />
                  <Text size="xs" fw={700} ta="center">Examine.com nutrition</Text>
                </Stack>
                <Text size="sm">
                  <b>Evidence-backed macro / sleep / water reasoning.</b> Same approach as
                  supplements — use published research to translate average calorie, macro,
                  sleep, and water trends into concrete effects on progress and fatigue,
                  rather than leaving them to guesswork.
                </Text>
              </Group>

              <Group gap="lg" wrap="nowrap" align="flex-start">
                <Stack gap={4} align="center" miw={96}>
                  <Globe size={32} />
                  <Text size="xs" fw={700} ta="center">OpenPowerlifting</Text>
                </Stack>
                <Text size="sm">
                  <b>Comparative benchmarking.</b> Score readiness and projected totals
                  against regional, national, and global populations over recent years,
                  filtered by federation, weight class, age, and sex.
                </Text>
              </Group>

              <Group gap="lg" wrap="nowrap" align="flex-start">
                <Stack gap={4} align="center" miw={96}>
                  <Database size={32} />
                  <Text size="xs" fw={700} ta="center">Demographics</Text>
                </Stack>
                <Text size="sm">
                  <b>Age and sex normalization.</b> Adjust e1RM and DOTS trajectories
                  against age-graded performance curves and sex-specific recovery profiles,
                  so year-over-year comparisons don&apos;t reward or penalize aging.
                </Text>
              </Group>

              <Group gap="lg" wrap="nowrap" align="flex-start">
                <Stack gap={4} align="center" miw={96}>
                  <BarChart3 size={32} />
                  <Text size="xs" fw={700} ta="center">In-session adjustments</Text>
                </Stack>
                <Text size="sm">
                  <b>Mid-session corrections.</b> Suggest load or set changes during a session
                  based on acute fatigue, failed sets, or injury flags — rather than waiting
                  until the next block evaluation to react.
                </Text>
              </Group>
            </Stack>
          </Paper>
        </Stack>

        <Divider />

        <Stack gap="md" id="data-collected">
          <Group gap="sm">
            <Database size={24} />
            <Title order={2}>Data we capture (and why we don&apos;t capture more)</Title>
          </Group>
          <Text>
            Everything below is either a direct input to a formula, a direct input to an
            AI reasoning tool, or context that changes how an output is interpreted. Fields
            the athlete would have to log obsessively to keep fresh are deliberately kept out.
          </Text>
          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
            {CAPTURED_DATA_ITEMS.map((item) => (
              <Paper key={item.title} withBorder p="md">
                <Text fw={600} size="sm" mb={4}>{item.title}</Text>
                <Text size="sm" c="dimmed">{item.description}</Text>
              </Paper>
            ))}
          </SimpleGrid>
        </Stack>

        <Divider />

        <Center pb="xl">
          <Text size="xs" c="dimmed" ta="center">
            Developed for statistical analysis of peaking programs. <br />
            Data is strictly used for performance modeling and visualization.
          </Text>
        </Center>
      </Stack>
    </Container>
  )
}
