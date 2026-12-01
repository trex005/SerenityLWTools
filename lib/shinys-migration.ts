// Absolute game-day phases from the original owner's tag start date and recurrence
// offset. A descendant can override tag dates, so infer these only at the source.
const legacyPhases = new Map<string, number>([
  ["dfb867b9-9ffc-4a60-baf2-bd89a1d18681", 1],
  ["7662a10a-144e-4dc5-8ae7-4c8af78b9e12", 2],
  ["e5263084-2b0f-4289-9ed1-ede774a62176", 0],
  ["2a5daed2-47ba-4f1e-9995-22eaa753d57a", 0],
  ["348bd1b9-9b62-43ac-89a9-b19e4cc21c91", 1],
  ["7bc581e0-a47e-4fa8-8ac3-5f0ddcbff8e6", 2],
])

export function legacyShinysPhase(id: unknown): number | undefined {
  return typeof id === "string" ? legacyPhases.get(id) : undefined
}

export function markLegacyShinysEvent<T extends Record<string, unknown>>(event: T): T & { shinysPhase?: number } {
  const phase = legacyShinysPhase(event.id)
  if (phase === undefined || event.shinysPhase !== undefined) return event
  return { ...event, shinysPhase: phase }
}
