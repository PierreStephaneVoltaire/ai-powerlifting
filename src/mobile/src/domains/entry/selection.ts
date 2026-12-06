import * as SecureStore from 'expo-secure-store'

const SELECTED_ATHLETE_KEY = 'nolift-mobile.selected-athlete'

let selectedAthlete: string | null = null
let loadedPerson: string | null = null

export function getSelectedAthlete(): string | null {
  return selectedAthlete
}

export function setSelectedAthlete(athlete: string | null): void {
  selectedAthlete = athlete
}

export async function loadSelectedAthlete(personPk: string | null): Promise<string | null> {
  if (!personPk) {
    selectedAthlete = null
    loadedPerson = null
    return null
  }
  if (loadedPerson === personPk) return selectedAthlete
  try {
    const stored = await SecureStore.getItemAsync(`${SELECTED_ATHLETE_KEY}.${personPk}`)
    selectedAthlete = stored || null
  } catch {
    selectedAthlete = null
  }
  loadedPerson = personPk
  return selectedAthlete
}

export async function persistSelectedAthlete(personPk: string | null, athlete: string | null): Promise<void> {
  selectedAthlete = athlete
  if (!personPk) return
  loadedPerson = personPk
  const key = `${SELECTED_ATHLETE_KEY}.${personPk}`
  try {
    if (athlete === null) {
      await SecureStore.deleteItemAsync(key)
    } else {
      await SecureStore.setItemAsync(key, athlete)
    }
  } catch {
    // persistence is best-effort; the in-memory selection still applies
  }
}

export async function clearSelectedAthlete(): Promise<void> {
  const person = loadedPerson
  selectedAthlete = null
  loadedPerson = null
  if (!person) return
  try {
    await SecureStore.deleteItemAsync(`${SELECTED_ATHLETE_KEY}.${person}`)
  } catch {
    // best-effort cleanup
  }
}