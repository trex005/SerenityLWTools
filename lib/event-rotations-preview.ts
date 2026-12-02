import { composeEventsForDate, type ConfigurationLayer } from "./serenity-engine/composition"
import { eventOccursOnDate, weekdayForDateKey } from "./serenity-engine/core"
import { eventAutomation } from "./serenity-engine/event-rotations"

/** Match Agenda's scheduled, visible events after date-specific composition. */
export function rotationTitlesForDate(layers: ConfigurationLayer[], date: string, localTag: string): string[] {
  const composed = composeEventsForDate({ layers, date, localTag })
  const weekday = weekdayForDateKey(date)
  return composed.events.filter((event: any) =>
    eventAutomation(event)
    && !event.archived
    && event.includeInBriefing !== false
    && event.dateIncludeOverrides?.[date] !== false
    && event.dateOverrides?.[date]?.hidden !== true
    && event.variations?.[weekday]?.hidden !== true
    && eventOccursOnDate(event, date, composed.tagConfig),
  ).map(event => String(event.title))
}
