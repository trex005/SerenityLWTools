import { createEmptyStoredEventOperations, mergePublishedAndStoredEventOperations, storeOwnedEvent } from "./local-event-operations"
import type { StoredEventOperations } from "./scoped-storage"
import { materializeShinysEvent, type ShinysSettings } from "./serenity-engine/shinys"
import type { NormalizedEventOperations } from "./serenity-engine/event-operations"
import { markLegacyShinysEvent } from "./shinys-migration"

export function addMissingShinysTemplates(
  tag: string,
  startDate: string,
  settings: ShinysSettings,
  published: NormalizedEventOperations,
  stored: StoredEventOperations | null,
): StoredEventOperations | undefined {
  const effective = mergePublishedAndStoredEventOperations(published, stored)
  const events = Object.values(effective.ownedEventsById)
  const phases = new Set(events.map((event) => markLegacyShinysEvent(event).shinysPhase))
  for (const id of stored?.suppressedPublishedOwnedIds ?? []) {
    const suppressed = published.ownedEventsById[id]
    if (suppressed) phases.add(markLegacyShinysEvent(suppressed).shinysPhase)
  }
  let result: StoredEventOperations | undefined
  for (const phase of [0, 1, 2]) {
    if (phases.has(phase)) continue
    const id = `shinys-${tag}-${phase}`
    if (effective.ownedEventsById[id]) throw new Error(`The event ID ${id} is already in use.`)
    const event = materializeShinysEvent({
      id, isAllDay: true, startTime: "", endTime: "", includeOnWebsite: true, includeInBriefing: true,
      days: ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
    }, phase, tag, startDate, settings)
    result = storeOwnedEvent(result ?? stored ?? createEmptyStoredEventOperations(), { ...event, id })
  }
  return result
}
