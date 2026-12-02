import { addDateKeyDays, eventOccursOnDate, validateDateKey, weekdayForDateKey, type TagConfig } from "./core"

export type EventException = {
  id: string
  when: "first" | "final" | "weekday" | "date"
  date?: string
  weekdays?: string[]
  action: "change" | "cancel" | "move" | "include"
  toDate?: string
  changes?: {
    title?: string
    tomorrowTitle?: string
    endOfDayTitle?: string
    color?: string
    order_value?: number
    titleSuffix?: string
    startTime?: string
    endTime?: string
    isAllDay?: boolean
    description?: string
    includeOnWebsite?: boolean
    includeInBriefing?: boolean
    remindTomorrow?: boolean
    remindEndOfDay?: boolean
  }
}

type EventData = Record<string, any>
type Source<T> = { event: T; tagConfig: TagConfig }
export type ProjectedOccurrence<T> = T & { occurrenceSourceDate: string }

function rulesFor(event: EventData): EventException[] {
  return Array.isArray(event.exceptions) ? event.exceptions.filter(rule => rule && typeof rule === "object") : []
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string") return false
  try {
    validateDateKey(value)
    return true
  } catch {
    return false
  }
}

const changeFields = [
  "title", "color", "order_value", "startTime", "endTime", "isAllDay", "description", "includeOnWebsite",
  "includeInBriefing", "remindTomorrow", "remindEndOfDay", "tomorrowTitle", "endOfDayTitle",
] as const

function projectSource<T extends EventData>(
  event: T,
  source: string,
  target: string,
  config: TagConfig,
  _adminModeView: boolean,
): ProjectedOccurrence<T> | undefined {
  const rules = rulesFor(event)
  const scheduled = eventOccursOnDate(event, source, config)
  if (!scheduled) {
    const managed = [0, 1, 2].includes(event.shinysPhase) || Boolean(event.automation)
    const included = rules.some(rule => rule.when === "date" && rule.action === "include" && rule.date === source)
    if (managed || !included) return
  }

  const weekday = weekdayForDateKey(source)
  const projected: EventData = { ...event, occurrenceSourceDate: source }
  let destination: string | undefined = source
  let suffix = ""
  for (const kind of ["weekday", "first", "final", "date"] as const) {
    const applicable = rules.filter(rule => rule.when === kind)
    if (!applicable.length) continue
    // Run boundaries use the authored recurrence. A hidden, cancelled or moved
    // neighbor must never promote a different day to first or final.
    if (kind === "first" || kind === "final") {
      if (!scheduled) continue
      const neighbor = addDateKeyDays(source, kind === "first" ? -1 : 1)
      if (eventOccursOnDate(event, neighbor, config)) continue
    }
    for (const rule of applicable) {
      if (kind === "weekday" && !rule.weekdays?.includes(weekday)) continue
      if (kind === "date" && rule.date !== source) continue
      if (rule.action === "cancel") {
        destination = undefined
        continue
      }
      if (rule.action === "move") {
        if (kind !== "date" || !validDate(rule.toDate)) continue
        destination = rule.toDate
      } else if (rule.action !== "change" && rule.action !== "include") continue
      const changes = rule.changes
      if (!changes) continue
      for (const key of changeFields) {
        if (changes[key] !== undefined) projected[key] = changes[key]
      }
      if (typeof changes.titleSuffix === "string") suffix = changes.titleSuffix.trim()
    }
  }
  if (destination !== target) return
  if (suffix) projected.title = [projected.title, suffix].filter(Boolean).join(" ")
  return projected as ProjectedOccurrence<T>
}

/** Resolve the requested day using source-day recurrence and source-day edits.
 * Date-scoped callers can supply source-day composition for inbound moves. */
export function resolveExceptions<T extends EventData>(
  event: T,
  dateKey: string,
  tagConfig: TagConfig,
  resolveSource?: (sourceDate: string) => Source<T> | undefined,
  adminModeView = false,
): ProjectedOccurrence<T>[] {
  const result: ProjectedOccurrence<T>[] = []
  const original = projectSource(event, dateKey, dateKey, tagConfig, adminModeView)
  if (original) result.push(original)
  const inbound = new Set<string>()
  for (const rule of rulesFor(event)) {
    if (rule.when === "date" && rule.action === "move" && rule.toDate === dateKey
      && rule.date !== dateKey && validDate(rule.date)) inbound.add(rule.date)
  }
  for (const sourceDate of [...inbound].sort()) {
    const source = resolveSource ? resolveSource(sourceDate) : { event, tagConfig }
    if (!source || source.event.archived) continue
    const projection = projectSource(source.event, sourceDate, dateKey, source.tagConfig, adminModeView)
    if (projection) result.push(projection)
  }
  return result
}
