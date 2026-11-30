export function upstreamStatus(error: unknown): number {
  if (typeof (error as { statusCode?: unknown })?.statusCode === 'number') return (error as { statusCode: number }).statusCode
  const match = String(error).match(/service error (\d+)/i)
  return match ? Number(match[1]) : 502
}
