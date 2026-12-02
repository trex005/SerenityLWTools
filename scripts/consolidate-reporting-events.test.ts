import test from "node:test"
import assert from "node:assert/strict"
import { addDateKeyDays } from "../lib/serenity-engine/core"
import { resolveExceptions } from "../lib/serenity-engine/exceptions"
import { mergeReportingWeekdays } from "./consolidate-reporting-events"

const config = { tags: { main: { startDate: "2025-01-05" } } }
const event = (id: string, days: string[], startOffset: number, endOffset?: number) => ({
  id, title: id, description: "", includeInBriefing: true,
  recurrence: { type: "days", startTag: "main", startOffset, onPeriods: 1, offPeriods: 0, daysOfWeek: days,
    ...(endOffset === undefined ? {} : { endOffset }) },
})
const fields = ["title", "description", "startTime", "endTime", "remindTomorrow", "remindEndOfDay", "includeInBriefing", "order_value"]
const project = (e: any) => Object.fromEntries(fields.map(key => [key, e[key] ?? ({ remindTomorrow: false, remindEndOfDay: false, includeInBriefing: true, order_value: 0 } as any)[key]]))

test("different historical starts retain exact occurrences and per-weekday reporting fields", () => {
  const a = { ...event("a", ["monday", "tuesday"], 0), description: "Register", endTime: "10:00", order_value: 7 }
  const b = { ...event("b", ["wednesday"], 255), title: "Final", endTime: "", remindEndOfDay: true }
  const input = { a, b }
  const before = structuredClone(input)
  const merged = mergeReportingWeekdays(input, config, "a", ["a", "b"])
  assert.deepEqual(input, before)
  assert.ok(merged.exceptions.some((rule: any) => rule.action === "cancel"))
  for (let day = "2025-01-01"; day <= "2027-01-01"; day = addDateKeyDays(day, 1)) {
    assert.deepEqual(resolveExceptions(merged, day, config).map(project),
      [a, b].flatMap(e => resolveExceptions(e, day, config)).map(project), day)
  }
})

test("finite adjacent days preserve inclusive end and final reminder behavior", () => {
  const a = { ...event("a", ["tuesday"], 9, 9), remindEndOfDay: true }
  const b = { ...event("b", ["wednesday"], 10, 10), remindEndOfDay: false }
  const merged = mergeReportingWeekdays({ a, b }, config, "a", ["a", "b"])
  assert.equal(merged.recurrence.endOffset, 10)
  assert.equal(resolveExceptions(merged, "2025-01-15", config)[0]?.remindEndOfDay, false)
  assert.deepEqual(resolveExceptions(merged, "2025-01-16", config), [])
})

test("overlapping weekday ownership and mixed bounds fail explicitly", () => {
  assert.throws(() => mergeReportingWeekdays({ a: event("a", ["monday"], 0), b: event("b", ["monday"], 0) }, config, "a", ["a", "b"]), /Overlapping/)
  assert.throws(() => mergeReportingWeekdays({ a: event("a", ["monday"], 0), b: event("b", ["tuesday"], 0, 1) }, config, "a", ["a", "b"]), /Mixed finite/)
})

test("unresolved shared anchor remains unresolved without invented aliases or dates", () => {
  const merged = mergeReportingWeekdays({ a: event("a", ["tuesday"], 9, 9), b: event("b", ["wednesday"], 10, 10) }, { tags: {} }, "a", ["a", "b"])
  assert.equal(merged.recurrence.startTag, "main")
  assert.equal(merged.recurrence.startOffset, 9)
  assert.equal(merged.recurrence.endOffset, 10)
  assert.ok(!merged.exceptions.some((rule: any) => rule.when === "date"))
})
