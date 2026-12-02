import { addDateKeyDays, dateKeyToDay, eventOccursOnDate, resolveRecurrenceDateKey } from "../lib/serenity-engine/core"
import type { ReportingFamily } from "./reporting-consolidation"

const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
const defaults: Record<string, any> = {
  title: "", description: "", startTime: "", endTime: "", isAllDay: false,
  includeOnWebsite: true, includeInBriefing: true, remindTomorrow: false, remindEndOfDay: false,
  order_value: 0,
}

/** Exact union of disjoint weekday templates with continuously active cycles.
 * Date cancellations preserve each member's original inclusive start/end bounds.
 * Unsupported schedules fail rather than silently flattening historical behavior. */
export function mergeReportingWeekdays(events: Record<string, any>, tagConfig: any, baseId: string, memberIds: string[]): any {
  const anchors = memberIds.map(id => events[id]?.recurrence?.startTag)
  const unresolved = anchors.every(anchor => anchor === anchors[0]) && !tagConfig.tags?.[anchors[0]]?.startDate
  // Keep a genuinely unresolved shared anchor unresolved. These templates
  // currently produce no occurrences; never infer an alias to another tag.
  const calculationConfig = unresolved
    ? { ...tagConfig, tags: { ...tagConfig.tags, [anchors[0]]: { startDate: "2000-01-02" } } }
    : tagConfig
  const members = memberIds.map(id => {
    const event = events[id]
    if (!event) throw new Error(`Missing reporting family member ${id}`)
    const r = event.recurrence
    if (!r || !["days", "weeks"].includes(r.type) || r.onPeriods !== 1 || r.offPeriods !== 0 ||
      !Array.isArray(r.daysOfWeek) || !r.daysOfWeek.length || event.exceptions?.length || event.variations ||
      event.dateOverrides || event.dateIncludeOverrides || event.automation || event.shinysPhase !== undefined) {
      throw new Error(`Unsupported reporting family schedule ${id}`)
    }
    return { event, start: resolveRecurrenceDateKey(r.startTag, r.startOffset, calculationConfig),
      end: r.endOffset === undefined ? undefined : resolveRecurrenceDateKey(r.startTag, r.endOffset, calculationConfig) }
  })
  const seen = new Set<string>()
  for (const { event } of members) for (const weekday of event.recurrence.daysOfWeek) {
    if (!weekdays.includes(weekday) || seen.has(weekday)) throw new Error(`Overlapping or invalid weekday ${weekday}`)
    seen.add(weekday)
  }
  if (members.some(m => m.end !== undefined) && members.some(m => m.end === undefined)) {
    throw new Error("Mixed finite and unbounded schedules cannot use finite date cancellations")
  }
  const base = structuredClone(events[baseId])
  const start = members.map(m => m.start).sort()[0]
  const end = members[0].end === undefined ? undefined : members.map(m => m.end!).sort().at(-1)!
  const origin = resolveRecurrenceDateKey(base.recurrence.startTag, 0, calculationConfig)
  base.recurrence = { type: "days", startTag: base.recurrence.startTag,
    startOffset: dateKeyToDay(start) - dateKeyToDay(origin), onPeriods: 1, offPeriods: 0,
    daysOfWeek: weekdays.filter(day => seen.has(day)),
    ...(end === undefined ? {} : { endOffset: dateKeyToDay(end) - dateKeyToDay(origin) }) }
  delete base.days
  delete base.order
  delete base.includeInExport
  const exceptions: any[] = []
  base.archived = members.every(m => Boolean(m.event.archived))
  for (const { event } of members) {
    if (event.archived && !base.archived) {
      exceptions.push({ id: `consolidated-${event.id}-archived`, when: "weekday", weekdays: event.recurrence.daysOfWeek, action: "cancel" })
    }
    const changes: Record<string, any> = {}
    for (const [field, fallback] of Object.entries(defaults)) {
      const value = event[field] ?? fallback
      if (value !== (base[field] ?? fallback)) changes[field] = value
    }
    // A missing color cannot be removed by the current exception ABI.
    if (event.color !== base.color) {
      if (event.color === undefined) throw new Error("Cannot remove inherited color with an exception")
      changes.color = event.color
    }
    if (Object.keys(changes).length) exceptions.push({ id: `consolidated-${event.id}-fields`, when: "weekday",
      weekdays: event.recurrence.daysOfWeek, action: "change", changes })
  }
  const lastStart = members.map(m => m.start).sort().at(-1)!
  // Only boundary shoulders can differ: the common interior has disjoint,
  // exhaustive weekday membership and identical always-on cycle semantics.
  const boundaryDates = new Set<string>()
  const addRange = (first: string, last: string) => {
    if (dateKeyToDay(last) - dateKeyToDay(first) > 10000) throw new Error("Historical boundary exceeds safe migration limit")
    for (let day = first; day <= last; day = addDateKeyDays(day, 1)) boundaryDates.add(day)
  }
  addRange(start, lastStart)
  if (end !== undefined) addRange(members.map(m => m.end!).sort()[0], end)
  for (const date of unresolved ? [] : [...boundaryDates].sort()) {
    if (eventOccursOnDate(base, date, tagConfig) && !members.some(m => eventOccursOnDate(m.event, date, tagConfig))) {
      exceptions.push({ id: `consolidated-boundary-${date}`, when: "date", date, action: "cancel" })
    }
  }
  if (exceptions.length) base.exceptions = exceptions
  else delete base.exceptions
  return base
}

const family = (name: string, baseId: string, otherId: string): ReportingFamily => ({ name, baseId,
  memberIds: [otherId], merge: (events, tagConfig) => mergeReportingWeekdays(events, tagConfig, baseId, [baseId, otherId]) })

export const recipes: ReportingFamily[] = [
  family("Desert Storm registration", "ev-6", "fc3ef9fe-0e81-4a26-b693-448794954e61"),
  family("Apex Arena", "9632b4bd-843c-41af-9282-7dc6d9a50aa0", "64f6f56b-98d4-46fb-b1cb-cee21e81679f"),
  family("Rookie Bootcamp", "c1c5189c-11d4-4472-ba99-38512b9b219a", "aca47939-2035-476d-a4e6-90ee8ebd2553"),
  family("Honorable campaign", "ev-1739556183702", "ev-1739556209550"),
]
