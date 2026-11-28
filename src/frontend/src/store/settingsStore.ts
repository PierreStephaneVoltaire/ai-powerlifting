import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Sex } from '@powerlifting/types'
import { normalizePlateInventory } from '@/utils/plateInventory'
import { lbToKg } from '@/utils/units'
import { applyLanguage, resolveInitialLanguage, type Language } from '@/i18n'

export type Unit = 'kg' | 'lb'
export type Theme = 'light' | 'dark' | 'system'
export type { Language }
type SessionsView = 'Month' | 'Agenda' | 'Compact'

interface SettingsState {
  unit: Unit
  barWeightKg: number
  barWeightCustomized: boolean
  sex: Sex
  theme: Theme
  language: Language
  defaultSessionsView: SessionsView
  plateInventoryKg: number[]
  plateInventoryLb: number[]

  toggleUnit: () => void
  setBarWeight: (kg: number) => void
  setSex: (sex: Sex) => void
  setTheme: (theme: Theme) => void
  setLanguage: (language: Language) => void
  setDefaultSessionsView: (view: SessionsView) => void
  setPlateInventoryKg: (plates: number[]) => void
  setPlateInventoryLb: (plates: number[]) => void
}

const DEFAULT_BAR_WEIGHT_KG: Record<Unit, number> = {
  kg: 20,
  lb: lbToKg(45),
}
const MANTINE_COLOR_SCHEME_KEY = 'mantine-color-scheme-value'

function isNear(value: number, target: number, tolerance = 0.02): boolean {
  return Math.abs(value - target) <= tolerance
}

export function defaultBarWeightKgForUnit(unit: Unit): number {
  return DEFAULT_BAR_WEIGHT_KG[unit]
}

function applyTheme(theme: Theme) {
  const root = document.documentElement
  const resolved = theme === 'system'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : theme

  try {
    window.localStorage.setItem(MANTINE_COLOR_SCHEME_KEY, theme === 'system' ? 'auto' : theme)
  } catch {
    // Ignore storage errors; the DOM attributes still keep the current page in sync.
  }

  if (resolved === 'dark') {
    root.classList.add('dark')
  } else {
    root.classList.remove('dark')
  }

  // Set Mantine color scheme attribute
  root.setAttribute('data-mantine-color-scheme', resolved)
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      unit: 'kg',
      barWeightKg: defaultBarWeightKgForUnit('kg'),
      barWeightCustomized: false,
      sex: 'male',
      theme: 'system',
      language: resolveInitialLanguage(),
      defaultSessionsView: 'Agenda',
      plateInventoryKg: [],
      plateInventoryLb: [],

      toggleUnit: () =>
        set((s) => {
          const nextUnit: Unit = s.unit === 'kg' ? 'lb' : 'kg'
          return {
            unit: nextUnit,
            barWeightKg: s.barWeightCustomized
              ? s.barWeightKg
              : defaultBarWeightKgForUnit(nextUnit),
          }
        }),

      setBarWeight: (kg) =>
        set((s) => ({
          barWeightKg: kg,
          barWeightCustomized: !isNear(kg, defaultBarWeightKgForUnit(s.unit)),
        })),

      setSex: (sex) => set({ sex }),

      setTheme: (theme) => {
        applyTheme(theme)
        set({ theme })
      },

      setLanguage: (language) => {
        applyLanguage(language)
        set({ language })
      },

      setDefaultSessionsView: (defaultSessionsView) => set({ defaultSessionsView }),

      setPlateInventoryKg: (plates) => set({ plateInventoryKg: normalizePlateInventory(plates) }),

      setPlateInventoryLb: (plates) => set({ plateInventoryLb: normalizePlateInventory(plates) }),
    }),
    {
      name: 'pl-settings',
      onRehydrateStorage: () => (state) => {
        if (state?.theme) {
          applyTheme(state.theme)
        }
        if (state?.language) {
          applyLanguage(state.language)
        }
      },
    }
  )
)
