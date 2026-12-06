import type {
  AgeCategory,
  FederationDisplayOptions,
  FederationLevel,
  FederationSex,
  FederationStandard,
  FederationStandardEntry,
  MasterFederation,
} from '@powerlifting/types'

export const FEDERATION_STATUSES = ['active', 'archived'] as const
export const STANDARD_UNITS = ['kg', 'dots'] as const
export const FEDERATION_LEVELS: FederationLevel[] = ['national', 'regional']
export const FEDERATION_SEXES: FederationSex[] = ['male', 'female']

const DEFAULT_WEIGHT_CLASSES_MALE: number[] = [53, 59, 66, 74, 83, 93, 105, 120]
const DEFAULT_WEIGHT_CLASSES_FEMALE: number[] = [43, 47, 52, 57, 63, 69, 76, 84]

export function defaultWeightClassesForSex(sex: FederationSex): number[] {
  return sex === 'female' ? [...DEFAULT_WEIGHT_CLASSES_FEMALE] : [...DEFAULT_WEIGHT_CLASSES_MALE]
}

let entryCounter = 0

export function newEntryId(): string {
  entryCounter += 1
  return `std-${Date.now().toString(36)}-${entryCounter}`
}

export function federationId(federation: MasterFederation): string {
  if (typeof federation.pk === 'string' && federation.pk.startsWith('FED#')) {
    return federation.pk.slice(4)
  }
  if (typeof federation.sk === 'string' && federation.sk.length > 0) {
    const suffix = federation.sk.replace(/^FED#/, '')
    if (suffix) return suffix
  }
  const pk = typeof federation.pk === 'string' && federation.pk.length > 0 ? federation.pk : 'fed'
  const name = typeof federation.name === 'string' && federation.name.trim().length > 0
    ? federation.name.trim()
    : 'unnamed'
  const skPart = typeof federation.sk === 'string' && federation.sk.length > 0 ? federation.sk : 'no-sk'
  return `${pk}::${skPart}::${name}`
}

export function sortYears(years: string[]): string[] {
  return [...years].sort((a, b) => Number(a) - Number(b))
}

export function buildEmptyStandard(): FederationStandard {
  return {
    start_date: '',
    end_date: '',
    entries: [],
  }
}

function levelRank(level: FederationLevel | undefined): number {
  if (level === 'national') return 0
  if (level === 'regional') return 1
  return 2
}

function sexRank(sex: FederationSex | undefined): number {
  if (sex === 'male') return 0
  if (sex === 'female') return 1
  return 2
}

const AGE_ORDER: Record<AgeCategory, number> = {
  subjunior: 0,
  junior: 1,
  open: 2,
  master1: 3,
  master2: 4,
  master3: 5,
  master4: 6,
}

function ageRank(age: AgeCategory | undefined): number {
  if (!age) return 99
  return AGE_ORDER[age]
}

export function sortEntries(entries: FederationStandardEntry[]): FederationStandardEntry[] {
  return [...entries].sort((a, b) => {
    const lr = levelRank(a.level) - levelRank(b.level)
    if (lr !== 0) return lr
    const sr = sexRank(a.sex) - sexRank(b.sex)
    if (sr !== 0) return sr
    const ar = ageRank(a.age_class) - ageRank(b.age_class)
    if (ar !== 0) return ar
    const aw = a.weight_class ?? ''
    const bw = b.weight_class ?? ''
    const an = Number(aw)
    const bn = Number(bw)
    if (Number.isFinite(an) && Number.isFinite(bn) && aw !== '' && bw !== '') {
      if (an !== bn) return an - bn
    } else if (aw !== bw) {
      return aw.localeCompare(bw)
    }
    const ac = a.category ?? ''
    const bc = b.category ?? ''
    if (ac !== bc) return ac.localeCompare(bc)
    return a.qualifying_total - b.qualifying_total
  })
}

export function sortStandards(standards: Record<string, FederationStandard>): Record<string, FederationStandard> {
  const next: Record<string, FederationStandard> = {}
  for (const year of sortYears(Object.keys(standards))) {
    const standard = standards[year]
    next[year] = {
      ...standard,
      entries: sortEntries(standard.entries ?? []),
    }
  }
  return next
}

export function entrySummary(
  entry: FederationStandardEntry,
  options: FederationDisplayOptions,
): string {
  const parts: string[] = []
  if (entry.level) parts.push(entry.level === 'national' ? 'National' : 'Regional')
  if (options.show_sex && entry.sex) parts.push(entry.sex === 'male' ? 'M' : 'F')
  if (options.show_age_class && entry.age_class) parts.push(entry.age_class)
  if (options.show_weight_class && entry.weight_class) parts.push(`${entry.weight_class} kg`)
  if (options.show_category && entry.category) parts.push(entry.category)
  return parts.join(' · ') || 'Any'
}

export function resolveDisplayOptions(
  pending: FederationDisplayOptions | null | undefined,
  fallback: FederationDisplayOptions | undefined,
): FederationDisplayOptions {
  return {
    show_sex: true,
    show_age_class: true,
    show_weight_class: true,
    show_category: true,
    ...(fallback ?? {}),
    ...(pending ?? {}),
  }
}

export function defaultEntryFor(sex: FederationSex, weightClass: string): FederationStandardEntry {
  return {
    id: newEntryId(),
    sex,
    weight_class: weightClass,
    qualifying_total: 0,
  }
}

export function addIpfWeightClassSet(
  standard: FederationStandard,
): FederationStandard {
  const used = new Set(standard.entries.map((entry) => `${entry.sex ?? ''}::${entry.weight_class ?? ''}`))
  const additions: FederationStandardEntry[] = []
  for (const sex of FEDERATION_SEXES) {
    for (const weightClass of defaultWeightClassesForSex(sex)) {
      const key = `${sex}::${String(weightClass)}`
      if (used.has(key)) continue
      additions.push(defaultEntryFor(sex, String(weightClass)))
    }
  }
  if (additions.length === 0) return standard
  return { ...standard, entries: [...standard.entries, ...additions] }
}
