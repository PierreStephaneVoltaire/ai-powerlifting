import { useSyncExternalStore } from 'react'
import * as SecureStore from 'expo-secure-store'

export type WeightUnit = 'kg' | 'lb'
export type ThemePreference = 'system' | 'light' | 'dark'
export type AppLanguagePreference = 'system' | 'en' | 'fr'
export type SessionsViewPreference = 'calendar' | 'compact'
export type CalculationSex = 'male' | 'female'

export interface DevicePrefs {
  unit: WeightUnit
  barWeightKg: number
  plateInventoryKg: number[]
  plateInventoryLb: number[]
  theme: ThemePreference
  language: AppLanguagePreference
  defaultSessionsView: SessionsViewPreference
  calculationSex: CalculationSex | null
}

export const DEFAULT_BAR_WEIGHT_KG = 20
export const DEFAULT_BAR_WEIGHT_LB_KG = 20.41165

const STORAGE_KEY = 'settings.devicePrefs'

const DEFAULT_PREFS: DevicePrefs = {
  unit: 'kg',
  barWeightKg: DEFAULT_BAR_WEIGHT_KG,
  plateInventoryKg: [],
  plateInventoryLb: [],
  theme: 'system',
  language: 'system',
  defaultSessionsView: 'calendar',
  calculationSex: null,
}

let prefs: DevicePrefs = DEFAULT_PREFS
const listeners = new Set<() => void>()
let hydrated = false

function emit(): void {
  for (const listener of listeners) listener()
}

function persist(): void {
  void SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(prefs)).catch(() => undefined)
}

function setState(patch: Partial<DevicePrefs>): void {
  prefs = { ...prefs, ...patch }
  emit()
  persist()
}

export function getDevicePrefs(): DevicePrefs {
  return prefs
}

export function subscribeDevicePrefs(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export async function hydrateDevicePrefs(): Promise<void> {
  if (hydrated) return
  hydrated = true
  try {
    const raw = await SecureStore.getItemAsync(STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as Partial<DevicePrefs>
    prefs = {
      unit: parsed.unit === 'lb' ? 'lb' : 'kg',
      barWeightKg: Number.isFinite(parsed.barWeightKg) ? Number(parsed.barWeightKg) : DEFAULT_BAR_WEIGHT_KG,
      plateInventoryKg: Array.isArray(parsed.plateInventoryKg) ? parsed.plateInventoryKg.map(Number).filter(value => Number.isFinite(value) && value > 0) : [],
      plateInventoryLb: Array.isArray(parsed.plateInventoryLb) ? parsed.plateInventoryLb.map(Number).filter(value => Number.isFinite(value) && value > 0) : [],
      theme: parsed.theme === 'light' || parsed.theme === 'dark' ? parsed.theme : 'system',
      language: parsed.language === 'en' || parsed.language === 'fr' ? parsed.language : 'system',
      defaultSessionsView:
        parsed.defaultSessionsView === 'compact' ? 'compact' : 'calendar',
      calculationSex: parsed.calculationSex === 'male' || parsed.calculationSex === 'female' ? parsed.calculationSex : null,
    }
    emit()
  } catch {
    prefs = DEFAULT_PREFS
  }
}

export function setUnit(unit: WeightUnit): void {
  const barWeightKg =
    Math.abs(prefs.barWeightKg - DEFAULT_BAR_WEIGHT_KG) < 0.01 && prefs.unit === 'kg'
      ? unit === 'lb'
        ? DEFAULT_BAR_WEIGHT_LB_KG
        : DEFAULT_BAR_WEIGHT_KG
      : prefs.barWeightKg
  setState({ unit, barWeightKg })
}

export function setBarWeightKg(barWeightKg: number): void {
  setState({ barWeightKg })
}

export function setPlateInventory(unit: WeightUnit, plates: number[]): void {
  const normalized = plates.map(Number).filter(value => Number.isFinite(value) && value > 0).sort((a, b) => a - b)
  if (unit === 'kg') setState({ plateInventoryKg: normalized })
  else setState({ plateInventoryLb: normalized })
}

export function setTheme(theme: ThemePreference): void {
  setState({ theme })
}

export function setLanguagePreference(language: AppLanguagePreference): void {
  setState({ language })
}

export function setDefaultSessionsView(view: SessionsViewPreference): void {
  setState({ defaultSessionsView: view })
}

export function setCalculationSex(sex: CalculationSex | null): void {
  setState({ calculationSex: sex })
}

export function useDevicePrefs(): DevicePrefs {
  return useSyncExternalStore(subscribeDevicePrefs, getDevicePrefs, getDevicePrefs)
}

export function useWeightUnit(): {
  unit: WeightUnit
  setWeightUnit: (unit: WeightUnit) => void
  toggleWeightUnit: () => void
} {
  const { unit } = useDevicePrefs()
  return {
    unit,
    setWeightUnit: setUnit,
    toggleWeightUnit: () => setUnit(unit === 'kg' ? 'lb' : 'kg'),
  }
}
