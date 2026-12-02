import assert from "node:assert/strict"
import test from "node:test"
import { normalizeEventOperations } from "../event-operations"
import { generateDailyReminders, generateDailyRemindersFromLayers } from "./reminders"

test("reminder channels use and sort their own titles with blank fallback", () => {
  const recurrence = { type: "days", startTag: "main", startOffset: 0, onPeriods: 1, offPeriods: 0, daysOfWeek: [] }
  const result = generateDailyReminders({
    reportDate: "2026-12-01", minutesUntilReset: 15,
    tagConfig: { tags: { main: { startDate: "2026-01-01" } } },
    events: [
      { id: "a", title: "Alpha", tomorrowTitle: " Zebra tomorrow ", endOfDayTitle: "Zebra tonight", remindTomorrow: true, remindEndOfDay: true, recurrence },
      { id: "b", title: "Beta", tomorrowTitle: " ", endOfDayTitle: "", remindTomorrow: true, remindEndOfDay: true, recurrence },
      { id: "c", title: "Gamma", tomorrowTitle: "Alpha tomorrow", remindTomorrow: true, recurrence },
    ],
  })
  assert.deepEqual(result.tomorrowReminders, ["\u2022 Alpha tomorrow", "\u2022 Beta", "\u2022 Zebra tomorrow"])
  assert.deepEqual(result.dayReminders, ["\u2022 Beta", "\u2022 Zebra tonight"])
})

test("exception reminder titles preserve the agenda title and can clear channel overrides", () => {
  const recurrence = { type: "days", startTag: "main", startOffset: 0, onPeriods: 1, offPeriods: 0, daysOfWeek: [] }
  const event = {
    id: "market", title: "Market", tomorrowTitle: "Market opens", endOfDayTitle: "Claim market rewards",
    remindTomorrow: true, remindEndOfDay: true, recurrence,
    exceptions: [
      { id: "today", when: "date", date: "2026-12-01", action: "change", changes: { endOfDayTitle: "Last chance tonight" } },
      { id: "tomorrow", when: "date", date: "2026-12-02", action: "change", changes: { tomorrowTitle: "Special market tomorrow", endOfDayTitle: " " } },
    ],
  }
  const report = (reportDate: string) => generateDailyReminders({ events: [event], reportDate, minutesUntilReset: 1,
    tagConfig: { tags: { main: { startDate: "2026-01-01" } } } })
  assert.deepEqual(report("2026-12-01").tomorrowReminders, ["\u2022 Special market tomorrow"])
  assert.deepEqual(report("2026-12-01").dayReminders, ["\u2022 Last chance tonight"])
  assert.deepEqual(report("2026-12-02").dayReminders, ["\u2022 Market"])
  assert.equal(event.title, "Market")
})

test("daily reminders render deterministic current and next-day content", () => {
  const recurrence = { type: "days" as const, startTag: "s4", startOffset: 0, onPeriods: 1, offPeriods: 0, daysOfWeek: [] }
  const result = generateDailyReminders({
    reportDate: "2026-08-10",
    minutesUntilReset: 60,
    tagConfig: { tags: { s4: { startDate: "2026-08-01" } } },
    events: [
      { id: "today", title: "Claim rewards", isAllDay: true, remindEndOfDay: true, recurrence },
      { id: "tomorrow", title: "Canyon", startTime: "18:00", remindTomorrow: true, recurrence },
    ],
  })
  assert.equal(result.content, "Reset in 1 hour!\n\nTomorrow:\n18:00 - Canyon\n\nReminders:\n• Claim rewards")
})

test("daily reminders compose today and tomorrow using different active stacks", () => {
  const recurrence = { type: "days", startTag: "main", startOffset: 0, onPeriods: 1, offPeriods: 0, daysOfWeek: [] }
  const result = generateDailyRemindersFromLayers({
    reportDate: "2026-01-01",
    minutesUntilReset: 30,
    layers: [
      {
        tag: "main",
        config: { tags: { main: { startDate: "2025-01-01" } } },
        eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [
          { kind: "owned", event: { id: "event", title: "Main", remindEndOfDay: true, remindTomorrow: true, recurrence } },
        ] }),
      },
      {
        tag: "season",
        config: { tags: { season: { startDate: "2025-01-01", endDate: "2026-01-01" } } },
        eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [
          { kind: "override", id: "event", set: { "/title": "Season" } },
        ] }),
      },
      {
        tag: "leaf",
        config: { tags: { leaf: { startDate: "2025-01-01" } } },
        eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [] }),
      },
    ],
  })
  assert.deepEqual(result.dayReminders, ["\u2022 Season"])
  assert.deepEqual(result.tomorrowReminders, ["\u2022 Main"])
})
