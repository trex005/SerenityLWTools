import type { ReportingFamily } from "./reporting-consolidation"

function cycleFamily(name: string, baseId: string, finalId: string, extendSunday: boolean): ReportingFamily {
  return { name, baseId, memberIds: [finalId], merge(events) {
    const base = events[baseId], final = events[finalId]
    if (!base) return final ? { ...structuredClone(final), id: baseId } : undefined
    const result = structuredClone(base)
    if (!final) return result
    result.archived = !!base.archived && !!final.archived
    if (extendSunday) {
      result.recurrence.daysOfWeek = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
      result.days = [...result.recurrence.daysOfWeek]
    }
    result.exceptions = [...(result.exceptions ?? [])]
    if (base.archived && !final.archived && extendSunday) {
      result.exceptions.push({ id: "consolidated-" + baseId + "-hidden-days", when: "weekday",
        weekdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"], action: "cancel" })
    }
    const changes = { title: final.title, description: final.description ?? "", startTime: final.startTime ?? "",
      endTime: final.endTime ?? "", isAllDay: !!final.isAllDay, includeOnWebsite: final.includeOnWebsite !== false,
      includeInBriefing: final.includeInBriefing !== false, remindTomorrow: !!final.remindTomorrow,
      remindEndOfDay: !!final.remindEndOfDay, order_value: final.order_value ?? 0 }
    result.exceptions.push({ id: "consolidated-" + baseId + "-final", when: "final",
      action: final.archived ? "cancel" : "change", ...(final.archived ? {} : { changes }) })
    result.exceptions.push(...structuredClone(final.exceptions ?? []))
    return result
  } }
}

export const cycleFamilies = [
  cycleFamily("Storm Arena", "4329a998-b697-4b0d-ae72-c629390328b4", "166617c9-707f-40a4-bb86-28ea496b7c9d", true),
  cycleFamily("3v3 Brawl", "5c1804c1-eae9-48f9-a94d-495eea6eb156", "e4c8595e-a3d1-4e45-b7bc-937729f74bde", false),
]
