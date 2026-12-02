import { composeOccurrencesForDate, type ConfigurationLayer } from "./serenity-engine/composition"
import { eventAutomation } from "./serenity-engine/event-rotations"

/** Match the briefing's scheduled, visible events after date-specific composition. */
export function rotationTitlesForDate(layers: ConfigurationLayer[], date: string, localTag: string): string[] {
  return composeOccurrencesForDate({ layers, date, localTag })
    .filter(({ event }) => eventAutomation(event) && event.includeInBriefing !== false)
    .map(({ event }) => String(event.title))
}
