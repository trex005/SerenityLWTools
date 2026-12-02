import assert from "node:assert/strict"
import test from "node:test"
import { resolveExceptions, type EventException } from "./exceptions"
import { composeOccurrencesForDate, type ConfigurationLayer } from "./composition"
import { normalizeEventOperations } from "./event-operations"
import { generateAgenda, generateAgendaFromLayers } from "./reports/agenda"
import { generateDailyReminders, generateDailyRemindersFromLayers } from "./reports/reminders"

const config = { tags: { main: { startDate: "2026-11-30" } } }
const base = {
  id: "deal",
  title: "Market",
  startTime: "08:00",
  remindTomorrow: true,
  recurrence: {
    type: "days" as const, startTag: "main", startOffset: 0, endOffset: 12,
    onPeriods: 1, offPeriods: 0, daysOfWeek: ["tuesday", "wednesday", "thursday"],
  },
}

function scheduled(exceptions: EventException[]) {
  return { ...base, exceptions }
}

test("weekday, run boundaries and exact dates compose by specificity on each run", () => {
  const event = scheduled([
    { id: "date", when: "date", date: "2026-12-01", action: "change", changes: { startTime: "14:00", titleSuffix: "Today" } },
    { id: "last", when: "final", action: "change", changes: { titleSuffix: "Last day" } },
    { id: "first", when: "first", action: "change", changes: { startTime: "10:00", titleSuffix: "Opens" } },
    { id: "wk", when: "weekday", weekdays: ["tuesday"], action: "change", changes: { startTime: "09:00", remindTomorrow: false } },
  ])
  const first = resolveExceptions(event, "2026-12-01", config)[0]
  assert.deepEqual([first.title, first.startTime, first.remindTomorrow], ["Market Today", "14:00", false])
  assert.equal(resolveExceptions(event, "2026-12-02", config)[0].title, "Market")
  assert.equal(resolveExceptions(event, "2026-12-03", config)[0].title, "Market Last day")
  assert.equal(resolveExceptions(event, "2026-12-08", config)[0].title, "Market Opens")
  assert.equal(resolveExceptions(event, "2026-12-04", config).length, 0)
  assert.equal(event.title, "Market")
})

test("moves preserve independent source edits and all collisions, and never shift boundary rules", () => {
  const event = scheduled([
    { id: "first", when: "first", action: "change", changes: { titleSuffix: "Opens" } },
    { id: "a", when: "date", date: "2026-12-01", action: "move", toDate: "2026-12-03" },
    { id: "b", when: "date", date: "2026-12-02", action: "move", toDate: "2026-12-03", changes: { titleSuffix: "Moved" } },
    { id: "c", when: "date", date: "2026-12-08", action: "cancel" },
  ])
  for (const day of ["01", "02", "08"]) assert.deepEqual(resolveExceptions(event, `2026-12-${day}`, config), [])
  const collisions = resolveExceptions(event, "2026-12-03", config)
  assert.deepEqual(collisions.map(item => [item.occurrenceSourceDate, item.title, item.id]), [
    ["2026-12-03", "Market", "deal"], ["2026-12-01", "Market Opens", "deal"], ["2026-12-02", "Market Moved", "deal"],
  ])
  assert.equal(resolveExceptions(event, "2026-12-09", config)[0].title, "Market")
})

test("inbound moves evaluate original recurrence in the source configuration", () => {
  const source = scheduled([{ id: "move", when: "date", date: "2026-12-01", action: "move", toDate: "2026-12-15" }])
  const target = { ...source, recurrence: { ...source.recurrence, onPeriods: 0 } }
  const resolve = (date: string) => date === "2026-12-01" ? { event: source, tagConfig: config } : undefined
  assert.equal(resolveExceptions(target, "2026-12-15", config, resolve)[0].occurrenceSourceDate, "2026-12-01")
  assert.deepEqual(resolveExceptions(target, "2026-12-15", config, () => undefined), [])
})

test("an explicit include can add an ordinary occurrence while cancellations still apply", () => {
  const include: EventException = { id: "added", when: "date", date: "2026-12-07", action: "include" }
  const event = scheduled([include])
  assert.equal(resolveExceptions(event, "2026-12-07", config).length, 1)
  assert.equal(resolveExceptions(event, "2026-12-07", config, undefined, true).length, 1)
  assert.deepEqual(resolveExceptions({ ...event, automation: { type: "hot-deal" } }, "2026-12-07", config), [])
  assert.deepEqual(resolveExceptions({ ...event, shinysPhase: 0 }, "2026-12-07", config), [])
  const cancel: EventException = { id: "hidden", when: "weekday", weekdays: ["monday"], action: "cancel" }
  assert.deepEqual(resolveExceptions(scheduled([include, cancel]), "2026-12-07", config), [])
})

test("agenda and reminders retain colliding moves and source-day boundary edits", () => {
  const event = { ...scheduled([
    { id: "first", when: "first", action: "change", changes: { titleSuffix: "Opens", startTime: "10:00" } },
    { id: "final", when: "final", action: "change", changes: { titleSuffix: "Closes", remindEndOfDay: true } },
    { id: "move-first", when: "date", date: "2026-12-01", action: "move", toDate: "2026-12-03" },
    { id: "move-middle", when: "date", date: "2026-12-02", action: "move", toDate: "2026-12-03", changes: { titleSuffix: "Extra", remindTomorrow: false } },
    { id: "cancel", when: "date", date: "2026-12-08", action: "cancel" },
  ]), remindEndOfDay: false }
  const report = generateAgenda({ events: [event], tagConfig: config, startDate: "2026-12-01", endDate: "2026-12-03" })
  assert.equal(report.eventCount, 3)
  assert.doesNotMatch(report.content, /Tuesday|Wednesday/)
  for (const title of ["Market Opens", "Market Closes", "Market Extra"]) assert.ok(report.content.includes(title))
  const before = generateDailyReminders({ events: [event], tagConfig: config, reportDate: "2026-12-02", minutesUntilReset: 30 })
  assert.equal(before.todayEventCount, 0)
  assert.equal(before.tomorrowEventCount, 3)
  assert.deepEqual(before.tomorrowReminders, ["08:00 - Market Closes", "10:00 - Market Opens"])
  const onDay = generateDailyReminders({ events: [event], tagConfig: config, reportDate: "2026-12-03", minutesUntilReset: 30 })
  assert.deepEqual(onDay.dayReminders, ["08:00 - Market Closes"])
  assert.equal(generateAgenda({ events: [event], tagConfig: config, startDate: "2026-12-08", endDate: "2026-12-08" }).eventCount, 0)
  assert.equal(generateDailyReminders({ events: [event], tagConfig: config, reportDate: "2026-12-07", minutesUntilReset: 30 }).tomorrowEventCount, 0)
})

test("date-scoped consumers use source-day overrides for moved events across a season boundary", () => {
  const event = scheduled([
    { id: "move", when: "date", date: "2026-12-01", action: "move", toDate: "2026-12-15" },
    { id: "first", when: "first", action: "change", changes: { titleSuffix: "Opens" } },
  ])
  const layers: ConfigurationLayer[] = [
    { tag: "main", config, eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [{ kind: "owned", event }] }) },
    { tag: "season", config: { tags: { season: { startDate: "2026-11-30", endDate: "2026-12-03" } } },
      eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [
        { kind: "override", id: "deal", set: { "/title": "Season market", "/startTime": "19:00" } },
      ] }) },
    { tag: "leaf", config: { tags: { leaf: { startDate: "2026-11-30" } } } },
  ]
  const occurrences = composeOccurrencesForDate({ layers, date: "2026-12-15" })
  assert.equal(occurrences.length, 1)
  assert.deepEqual([occurrences[0].event.title, occurrences[0].event.startTime, occurrences[0].event.occurrenceSourceDate],
    ["Season market Opens", "19:00", "2026-12-01"])
  assert.equal(occurrences[0].schedule.title, "Market")
  const agenda = generateAgendaFromLayers({ layers, startDate: "2026-12-15", endDate: "2026-12-15" })
  assert.equal(agenda.eventCount, 1)
  assert.match(agenda.content, /19:00: Season market Opens/)
  const reminders = generateDailyRemindersFromLayers({ layers, reportDate: "2026-12-14", minutesUntilReset: 15 })
  assert.deepEqual(reminders.tomorrowReminders, ["19:00 - Season market Opens"])
  assert.equal(composeOccurrencesForDate({ layers, date: "2026-12-01" }).length, 0)
})

test("managed phases retain first/final edits through composition and report consumers", () => {
  const event = { ...scheduled([
    { id: "first", when: "first", action: "change", changes: { titleSuffix: "Starts", remindTomorrow: false } },
    { id: "final", when: "final", action: "change", changes: { titleSuffix: "Ends", remindEndOfDay: true } },
  ]), shinysPhase: 1 }
  const layers: ConfigurationLayer[] = [{ tag: "main", config,
    eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [{ kind: "owned", event }] }) }]
  assert.equal(composeOccurrencesForDate({ layers, date: "2026-12-01" })[0].event.title, "Market Starts")
  assert.equal(composeOccurrencesForDate({ layers, date: "2026-12-03" })[0].event.title, "Market Ends")
  const agenda = generateAgendaFromLayers({ layers, startDate: "2026-12-01", endDate: "2026-12-04" })
  assert.equal(agenda.eventCount, 3)
  assert.match(agenda.content, /Market Starts/)
  assert.match(agenda.content, /Market Ends/)
  assert.equal(generateDailyRemindersFromLayers({ layers, reportDate: "2026-11-30", minutesUntilReset: 1 }).tomorrowReminders.length, 0)
  assert.deepEqual(generateDailyRemindersFromLayers({ layers, reportDate: "2026-12-03", minutesUntilReset: 1 }).dayReminders, ["08:00 - Market Ends"])
})

test("a moved occurrence survives its owning parent's expired lifetime", () => {
  const event = scheduled([
    { id: "move", when: "date", date: "2026-12-01", action: "move", toDate: "2026-12-15" },
  ])
  const layers: ConfigurationLayer[] = [
    { tag: "main", config: { tags: { main: { startDate: "2026-11-30", endDate: "2026-12-03" } } },
      eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [{ kind: "owned", event }] }) },
    { tag: "leaf", config: { tags: { leaf: { startDate: "2026-11-30" } } } },
  ]
  const occurrences = composeOccurrencesForDate({ layers, date: "2026-12-15" })
  assert.equal(occurrences.length, 1)
  assert.equal(occurrences[0].event.occurrenceSourceDate, "2026-12-01")
  assert.equal(generateAgendaFromLayers({ layers, startDate: "2026-12-15", endDate: "2026-12-15" }).eventCount, 1)
  assert.deepEqual(generateDailyRemindersFromLayers({ layers, reportDate: "2026-12-14", minutesUntilReset: 1 }).tomorrowReminders,
    ["08:00 - Market"])
  assert.equal(composeOccurrencesForDate({ layers, date: "2026-12-16" }).length, 0)
})

test("source-only pointer edits can retarget an inbound move", () => {
  const event = scheduled([
    { id: "move", when: "date", date: "2026-12-01", action: "move", toDate: "2026-12-10" },
  ])
  const layers: ConfigurationLayer[] = [
    { tag: "main", config, eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [{ kind: "owned", event }] }) },
    { tag: "season", config: { tags: { season: { startDate: "2026-11-30", endDate: "2026-12-03" } } },
      eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [
        { kind: "override", id: "deal", set: { "/exceptions/0/toDate": "2026-12-15", "/title": "Retargeted" } },
      ] }) },
    { tag: "leaf", config: { tags: { leaf: { startDate: "2026-11-30" } } } },
  ]
  const agenda = generateAgendaFromLayers({ layers, startDate: "2026-12-15", endDate: "2026-12-15" })
  assert.equal(agenda.eventCount, 1)
  assert.match(agenda.content, /Retargeted/)
  assert.deepEqual(generateDailyRemindersFromLayers({ layers, reportDate: "2026-12-14", minutesUntilReset: 1 }).tomorrowReminders,
    ["08:00 - Retargeted"])
})

test("source-only scalar edits can create or redate a move without scanning cancellation dates", () => {
  for (const changeDate of [false, true]) {
    const event = scheduled([
      { id: "move", when: "date", date: changeDate ? "2026-12-02" : "2026-12-01",
        action: changeDate ? "move" : "change", toDate: "2026-12-15" },
      { id: "unrelated", when: "date", date: "2026-12-08", action: "cancel" },
    ])
    const layers: ConfigurationLayer[] = [
      { tag: "main", config, eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [{ kind: "owned", event }] }) },
      { tag: "season", config: { tags: { season: { startDate: "2026-11-30", endDate: "2026-12-03" } } },
        eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [{ kind: "override", id: "deal",
          set: changeDate ? { "/exceptions/0/date": "2026-12-01" } : { "/exceptions/0/action": "move" } }] }) },
      { tag: "leaf", config: { tags: { leaf: { startDate: "2026-11-30" } } } },
    ]
    const occurrences = composeOccurrencesForDate({ layers, date: "2026-12-15" })
    assert.deepEqual(occurrences.map(item => item.event.occurrenceSourceDate), ["2026-12-01"])
  }
})
