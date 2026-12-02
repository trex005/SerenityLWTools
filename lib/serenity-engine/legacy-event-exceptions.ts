import type { EventException } from "./exceptions"

/** Convert a fully merged pre-exceptions event at the input boundary. This also
 * accepts unpublished browser drafts and sites still serving the previous JSON. */
export function normalizeLegacyEvent<T extends Record<string, any>>(event: T): T {
  if (!event || !("variations" in event || "dateOverrides" in event || "dateIncludeOverrides" in event)) return event
  const { variations, dateOverrides, dateIncludeOverrides, ...rest } = event
  if (Array.isArray(rest.exceptions)) return rest as T
  const rules: EventException[] = []
  for (const [date, included] of Object.entries(dateIncludeOverrides ?? {})) {
    rules.push({ id: `legacy-inclusion-${date}`, when: "date", date, action: included ? "include" : "cancel" })
  }
  for (const [kind, patches] of [["weekday", variations], ["date", dateOverrides]] as const) {
    for (const [key, patch] of Object.entries(patches ?? {})) {
      if (!patch || typeof patch !== "object") continue
      const { hidden, ...fields } = patch as Record<string, unknown>
      const changes: Record<string, unknown> = {}
      for (const field of ["startTime", "endTime", "description", "isAllDay", "title", "color", "order_value",
        "includeOnWebsite", "includeInBriefing", "remindTomorrow", "remindEndOfDay"]) {
        if (fields[field] !== undefined) changes[field] = fields[field]
      }
      if (!hidden && !Object.keys(changes).length) continue
      rules.push({
        id: `legacy-${kind}-${key}`,
        ...(kind === "weekday" ? { when: kind, weekdays: [key] } : { when: kind, date: key }),
        ...(hidden ? { action: "cancel" } : { action: "change", changes }),
      })
    }
  }
  return (rules.length ? { ...rest, exceptions: rules } : rest) as T
}
