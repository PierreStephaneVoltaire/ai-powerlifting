export type LocalParam = string | string[] | undefined

export function firstParam(value: LocalParam): string | undefined {
  return typeof value === 'string' ? value : value?.[0]
}