import { Activity, Search } from 'lucide-react'
import { Badge, Box, Button, Container, Divider, Group, Paper, SimpleGrid, Stack, Table, Text, TextInput, Title } from '@mantine/core'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { currentOrigin, usePageMeta, type PageMetaOptions } from '@/utils/pageMeta'

export function PublicLayout({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <Stack gap={0} mih="100dvh">
      <Group
        component="nav"
        aria-label="Public navigation"
        justify="space-between"
        wrap="nowrap"
        px={{ base: 'xs', sm: 'md' }}
        h={52}
        style={{ borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-surface)' }}
      >
        <Button component={Link} to="/" variant="subtle" size="sm" px={8} aria-label="NoLift home" style={{ minHeight: 44 }}>
          <Group gap={7} wrap="nowrap">
            <Activity size={19} color="var(--accent-blue)" />
            <Text span fw={700} size="sm" c="var(--text-primary)">NoLift</Text>
          </Group>
        </Button>
        <Group gap={4} wrap="nowrap">
          <Button component={Link} to="/profiles" variant="subtle" size="xs" px={8} style={{ minHeight: 44 }}>{t('nav.search')}</Button>
          <Button component={Link} to="/about" variant="subtle" size="xs" px={8} style={{ minHeight: 44 }}>{t('nav.about')}</Button>
          <Button component={Link} to="/login" variant="light" size="xs" px={10} style={{ minHeight: 44 }}>{t('nav.signIn')}</Button>
          <Button component="a" href="/api/auth/signup" variant="filled" size="xs" px={10} style={{ minHeight: 44 }}>{t('nav.signUp')}</Button>
        </Group>
      </Group>
      <Box component="main" px={{ base: 'md', sm: 'lg' }} py={{ base: 'md', sm: 'lg' }} maw={1280} mx="auto" w="100%" style={{ flex: 1 }}>{children}</Box>
    </Stack>
  )
}

const EXAMPLE_LIFTS = [
  { lift: 'Squat', color: 'var(--lift-squat)', e1rm: '212.5', first: '195.0', second: '205.0', third: '210.0' },
  { lift: 'Bench', color: 'var(--lift-bench)', e1rm: '140.0', first: '127.5', second: '135.0', third: '137.5' },
  { lift: 'Deadlift', color: 'var(--lift-deadlift)', e1rm: '250.0', first: '227.5', second: '240.0', third: '247.5' },
]

const SCOPE_ITEMS = [
  {
    title: 'Programs & sessions',
    description: 'Blocks and phases anchored to a Competition Entry. Log planned and actual sets, kilograms, reps, RPE, session bodyweight, pre-session wellness, and lift videos, or import an existing spreadsheet.',
  },
  {
    title: 'Peaking & fatigue math',
    description: 'Deterministic e1RM, DOTS, IPF GL, phase-adjusted INOL, EWMA ACWR, 4D fatigue state, Banister fitness–fatigue, PRR projection calibration, readiness, and meet-day attempt selection.',
  },
  {
    title: 'Coach & Handler grants',
    description: 'Athletes own their records. Coach and Handler grants attach to a Competition Entry, expire seven days after the competition date, and can be revoked at any time.',
  },
  {
    title: 'Signal over logging friction',
    description: 'Per-meal macros, nightly sleep scores, and continuous wearable streams are not required. Every stored field feeds a documented formula or a scoped evaluation tool.',
  },
]

export function landingPageMeta(origin: string): PageMetaOptions {
  return {
    title: 'NoLift — Powerlifting Meet-Prep Portal',
    description: 'Powerlifting meet-prep notebook. Build training blocks anchored to a target competition, log sets with load and RPE, and compute e1RM, fatigue, readiness, and attempt selection.',
    path: '/',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'NoLift',
      url: `${origin}/`,
      description: 'Competition-geared powerlifting meet-prep portal and public athlete/coach directory.',
      potentialAction: {
        '@type': 'SearchAction',
        target: `${origin}/profiles?q={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    },
  }
}

export default function LandingPage() {
  usePageMeta(landingPageMeta(currentOrigin()))
  const navigate = useNavigate()
  const [query, setQuery] = useState('')

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = query.trim()
    navigate(trimmed ? `/profiles?q=${encodeURIComponent(trimmed)}` : '/profiles')
  }

  return (
    <Container size="lg" px={0}>
      <Stack gap="xl" py={{ base: 'xs', sm: 'md' }}>
        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xl" style={{ alignItems: 'center' }}>
          <Stack gap="md">
            <Title order={1}>Powerlifting meet-prep notebook</Title>
            <Text size="md" c="dimmed" maw={560}>
              Build training blocks anchored to a target competition, log planned and actual sets
              (kilograms, reps, RPE, failed sets), and compute e1RM progression, fatigue, readiness,
              and attempt selection from logged training.
            </Text>
            <Group gap="sm" wrap="wrap">
              <Button component="a" href="/api/auth/signup" size="md" style={{ minHeight: 44 }} data-testid="landing-signup">
                Sign up
              </Button>
              <Button component="a" href="/oauth2/start?rd=%2F" variant="default" size="md" style={{ minHeight: 44 }} data-testid="landing-signin">
                Sign in
              </Button>
            </Group>
            <Text size="xs" c="dimmed" maw={520}>
              Register with a username and password, or continue with Discord through Sign in.
              Personal training records remain private unless an Athlete publishes specific domains.
            </Text>
          </Stack>

          <Paper withBorder radius="md" p={0} style={{ overflow: 'hidden' }} aria-label="Example meet-prep attempt plan">
            <Group
              justify="space-between"
              px="md"
              py="sm"
              wrap="wrap"
              gap="xs"
              style={{ borderBottom: '1px solid var(--border-subtle)' }}
            >
              <Group gap="xs">
                <Text fw={600} size="sm">Target entry</Text>
                <Badge variant="light" color="gray" size="xs">Example</Badge>
              </Group>
              <Text size="xs" c="dimmed" ff="monospace">83 kg · Raw · BW 82.6 kg</Text>
            </Group>

            <Table fz="xs" horizontalSpacing="md" verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Lift</Table.Th>
                  <Table.Th ta="right">e1RM</Table.Th>
                  <Table.Th ta="right">1st</Table.Th>
                  <Table.Th ta="right">2nd</Table.Th>
                  <Table.Th ta="right">3rd</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {EXAMPLE_LIFTS.map((row) => (
                  <Table.Tr key={row.lift}>
                    <Table.Td fw={600}>
                      <Group gap={8} wrap="nowrap">
                        <Box
                          component="span"
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background: row.color,
                            display: 'inline-block',
                            flexShrink: 0,
                          }}
                        />
                        <span>{row.lift}</span>
                      </Group>
                    </Table.Td>
                    <Table.Td ta="right" ff="monospace">{row.e1rm}</Table.Td>
                    <Table.Td ta="right" ff="monospace">{row.first}</Table.Td>
                    <Table.Td ta="right" ff="monospace">{row.second}</Table.Td>
                    <Table.Td ta="right" ff="monospace" fw={600} c="var(--accent-blue)">{row.third}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>

            <Group
              justify="space-between"
              px="md"
              py="xs"
              wrap="wrap"
              gap="xs"
              style={{ borderTop: '1px solid var(--border-subtle)', background: 'var(--bg-elevated)' }}
            >
              <Text size="xs" c="dimmed">
                Planned total <Text span fw={600} ff="monospace" c="var(--text-primary)">595.0 kg</Text>
              </Text>
              <Text size="xs" c="dimmed">
                DOTS <Text span fw={600} ff="monospace" c="var(--text-primary)">402.8</Text>
              </Text>
              <Text size="xs" c="dimmed">
                Readiness <Text span fw={600} ff="monospace" c="var(--text-primary)">84 / 100</Text>
              </Text>
            </Group>
          </Paper>
        </SimpleGrid>

        <Divider />

        <Stack gap="md">
          <Title order={2} size="h3">What the portal tracks</Title>
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="lg">
            {SCOPE_ITEMS.map((item) => (
              <Stack key={item.title} gap={4}>
                <Text fw={600} size="sm">{item.title}</Text>
                <Text size="sm" c="dimmed">{item.description}</Text>
              </Stack>
            ))}
          </SimpleGrid>
        </Stack>

        <Divider />

        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
          <Paper withBorder radius="md" p={{ base: 'md', sm: 'lg' }}>
            <Stack gap="sm" h="100%">
              <Title order={2} size="h4">Search public profiles</Title>
              <Text size="sm" c="dimmed" style={{ flex: 1 }}>
                Find Athletes and Coaches who have published a profile by handle, display name, federation, weight class, or approved tag.
              </Text>
              <form action="/profiles" method="get" onSubmit={handleSearch}>
                <Group gap="xs" wrap="nowrap">
                  <TextInput
                    name="q"
                    value={query}
                    onChange={(event) => setQuery(event.currentTarget.value)}
                    placeholder="Handle or display name"
                    aria-label="Handle or display name"
                    style={{ flex: 1 }}
                  />
                  <Button type="submit" variant="default" leftSection={<Search size={15} />}>
                    Search
                  </Button>
                </Group>
              </form>
              <Group gap="xs">
                <Button component={Link} to="/profiles" variant="subtle" size="xs" px={0}>
                  Browse full directory
                </Button>
              </Group>
            </Stack>
          </Paper>

          <Paper withBorder radius="md" p={{ base: 'md', sm: 'lg' }}>
            <Stack gap="sm" h="100%">
              <Title order={2} size="h4">Methodology &amp; formulas</Title>
              <Text size="sm" c="dimmed" style={{ flex: 1 }}>
                Exact mathematical formulas, variable definitions, interpretation thresholds, known model limitations, and the complete inventory of captured data.
              </Text>
              <Group gap="xs" wrap="wrap">
                <Button component={Link} to="/about" variant="default">
                  About the methodology
                </Button>
                <Button component={Link} to="/about#data-collected" variant="subtle">
                  Data inventory
                </Button>
              </Group>
            </Stack>
          </Paper>
        </SimpleGrid>
      </Stack>
    </Container>
  )
}
