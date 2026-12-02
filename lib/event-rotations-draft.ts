import { deepEqual } from "./config-merge"

import type { EventRotations } from "./serenity-engine/event-rotations"
export type { EventRotations } from "./serenity-engine/event-rotations"
/** Null removes a leaf setting; a nested null explicitly disables that rotation. */
export type EventRotationsDraft = { [K in keyof EventRotations]?: EventRotations[K] | { inherit: true } }

export function applyEventRotationsDraft(config: Record<string, any>, draft: EventRotationsDraft | null) {
  if (!draft) return config
  const eventRotations = { ...config.eventRotations }
  for (const [key, value] of Object.entries(draft)) {
    if (value && "inherit" in value) delete eventRotations[key]
    else eventRotations[key] = value
  }
  const result = { ...config }
  if (Object.keys(eventRotations).length) result.eventRotations = eventRotations
  else delete result.eventRotations
  return result
}

export function buildEventRotationsDraft(published: Record<string, any>, candidate: EventRotations): EventRotationsDraft {
  const draft: EventRotationsDraft = {}
  for (const key of ["hotDeals", "alternating"] as const) {
    if (!deepEqual(published.eventRotations?.[key], candidate[key])) {
      Object.assign(draft, { [key]: candidate[key] === undefined ? { inherit: true } : candidate[key] })
    }
  }
  return draft
}
