export function toggleBlockSelection(selected: string[], blockKey: string, checked: boolean): string[] {
  return checked ? [...new Set([...selected, blockKey])] : selected.filter(key => key !== blockKey)
}
