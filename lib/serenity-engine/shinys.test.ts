import assert from "node:assert/strict"
import test from "node:test"
import { composeEventsForDate, shinysForDate, type ConfigurationLayer } from "./composition"
import { normalizeEventOperations } from "./event-operations"
import { calculateShinysSnapshot, formatShinysTitle, resolveShinysSettings } from "./shinys"
import { invoke } from "./index"

const groups = [[11, 17], [18, 20]]
const servers = [
  { id: "11", timestamp: "7200000" },
  { id: "12", timestamp: 7200000 + 86400000 - 1 },
  { id: "13", timestamp: 7200000 + 86400000 },
  { id: "14", timestamp: 7200000 - 1 },
  { id: "15", timestamp: "123oops" },
  { id: "17", timestamp: null },
]
const snapshot = { group: [11, 17], phases: [[11, 12], [13], [14]], skipped: [15, 16, 17] }

test("CPT rotation uses the UTC-2 opening day, skipping missing or invalid timestamps", () => {
  assert.deepEqual(calculateShinysSnapshot(12, groups, servers), snapshot)
  assert.throws(() => calculateShinysSnapshot(10, groups, servers), /group/i)
  assert.deepEqual(JSON.parse(invoke(JSON.stringify({
    operation: "calculate-shinys-snapshot", input: { serverId: 12, groups, servers },
  }))).result, snapshot)
})

test("labels sort, deduplicate and compress consecutive numeric IDs", () => {
  assert.equal(formatShinysTitle([1001, 996, 995, 994, 995]), "SHINYs in 994-996, 1001")
  assert.equal(formatShinysTitle([]), "No SHINYs in this group today")
})

const settings = (shinys: Record<string, unknown>) => ({ config: { shinys } })

test("leaf inherits a matching snapshot and adds explicit exclusions to the effective home", () => {
  const root = settings({ serverId: 11, excludedServers: [14], snapshot })
  const child = settings({ serverId: 12, excludedServers: [13] })
  assert.deepEqual(resolveShinysSettings([root, child]), {
    serverId: 12, snapshot, explicitlyExcludedServers: [13, 14], excludedServers: [12, 13, 14],
  })
  assert.equal(resolveShinysSettings([root, settings({ serverId: 18 })]).snapshot, undefined)
})

test("date query and scheduled events share tag-relative recurrence across inactive parents", () => {
  const layers: ConfigurationLayer[] = [
    { tag: "root", config: { tags: { root: { startDate: "1970-02-01" } }, shinys: { serverId: 12, snapshot } },
      eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [0,1,2].map(phase => ({
        kind: "owned", event: { id: "phase" + phase, title: "Old", shinysPhase: phase, description: "Keep" },
      })) }) },
    { tag: "leaf", config: { tags: { leaf: { startDate: "1970-01-02" } }, shinys: { excludedServers: [13] } } },
  ]
  const input = { layers, date: "1970-01-04" }
  const composed = composeEventsForDate(input)
  assert.deepEqual(composed.activeSourceTags, ["leaf"])
  assert.equal(composed.events.length, 3)
  const event = composed.events.find(event => event.id === "phase0")!
  assert.equal(event.description, "Keep")
  assert.equal(event.title, "SHINYs in 11")
  assert.equal((event.recurrence as any).startTag, "leaf")
  assert.equal((event.recurrence as any).startOffset, 2)
  assert.deepEqual(shinysForDate(input), { servers: [11] })
  assert.deepEqual(shinysForDate({ layers, date: "1970-01-01" }), { servers: [] })
  assert.deepEqual(shinysForDate({ layers, date: "1970-01-02" }), { servers: [] })
  assert.deepEqual(JSON.parse(invoke(JSON.stringify({ operation: "shinys-for-date", input }))).result, { servers: [11] })
})

test("malformed and ambiguous ranges report actionable group errors", () => {
  for (const invalid of [[11, 17, 60], [17, 11], ["11", 17], null, { start: 11, end: 17 }]) {
    assert.throws(() => calculateShinysSnapshot(12, [invalid as any], servers), /invalid server group/i)
  }
  assert.throws(() => calculateShinysSnapshot(12, [[11, 15], [12, 17]], servers), /exactly one server group/)
})

test("the numeric SHINYs query follows a moved phase to its new date", () => {
  const layers: ConfigurationLayer[] = [{
    tag: "root",
    config: { tags: { root: { startDate: "1970-01-01" } }, shinys: { serverId: 12, snapshot } },
    eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [{
      kind: "owned",
      event: { id: "phase0", title: "Phase", shinysPhase: 0, exceptions: [{
        id: "rescheduled", when: "date", date: "1970-01-04", action: "move", toDate: "1970-01-05",
      }] },
    }] }),
  }]
  assert.deepEqual(shinysForDate({ layers, date: "1970-01-04" }).servers, [])
  assert.deepEqual(shinysForDate({ layers, date: "1970-01-05" }).servers, [11])
})

test("a malformed nearer snapshot cannot override a valid inherited snapshot", () => {
  const conflicting = { ...snapshot, phases: [[11, 12], [12, 13], [14]] }
  const layers = [settings({ serverId: 12, snapshot }), settings({ snapshot: conflicting })]
  assert.deepEqual(resolveShinysSettings(layers).snapshot, snapshot)
})

test("legacy template migration preserves ordinary events and honors archive and date visibility", () => {
  const id = "e5263084-2b0f-4289-9ed1-ede774a62176"
  const config = { tags: { leaf: { startDate: "1970-01-01" } } }
  const legacy = { id, title: "SHINYs in 999", isAllDay: true }
  const build = (event: typeof legacy & Record<string, unknown>, managed = true): ConfigurationLayer[] => [{
    tag: "leaf", config: managed ? { ...config, shinys: { serverId: 12, snapshot } } : config,
    eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [
      { kind: "owned", event }, { kind: "owned", event: { id: "other", title: "SHINYs in 999" } },
    ] }),
  }]
  const date = "1970-01-01"
  const migrated = composeEventsForDate({ date, layers: build(legacy) })
  assert.equal(migrated.events.find(event => event.id === id)?.title, "SHINYs in 11")
  assert.equal(migrated.events.find(event => event.id === "other")?.title, "SHINYs in 999")
  assert.deepEqual(composeEventsForDate({ date, layers: build(legacy, false) }).events[0], legacy)
  for (const edit of [{ archived: true }, { dateIncludeOverrides: { [date]: false } }, { variations: { thursday: { hidden: true } } }]) {
    assert.deepEqual(shinysForDate({ date, layers: build({ ...legacy, ...edit }) }), { servers: [] })
  }
})

test("group overlap is rejected even when the home server has only one matching range", () => {
  assert.throws(() => calculateShinysSnapshot(11, [[18, 30], [10, 20]], servers), /overlap/i)
})

test("positive date overrides cannot add a SHINYs phase outside its rotation", () => {
  const before = "1970-01-01"
  const first = "1970-01-02"
  const events = [0, 1, 2].map(phase => ({
    id: "phase" + phase, title: "Old", shinysPhase: phase, remindEndOfDay: true,
    dateIncludeOverrides: { [before]: true, [first]: true },
  }))
  const layers = [{
    tag: "leaf", config: { tags: { leaf: { startDate: first } }, shinys: { serverId: 12, snapshot } },
    eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [
      ...events.map(event => ({ kind: "owned", event })),
      { kind: "owned", event: { id: "ordinary", title: "Ordinary", dateIncludeOverrides: { [before]: true } } },
    ] }),
  }]
  assert.deepEqual(shinysForDate({ layers, date: before }), { servers: [] })
  assert.deepEqual(shinysForDate({ layers, date: first }), { servers: [13] })
  const result = (operation: string, input: object) => JSON.parse(invoke(JSON.stringify({ operation, input: { layers, ...input } }))).result
  const agenda = result("agenda-from-layers", { startDate: before, endDate: first })
  assert.equal(agenda.eventCount, 2)
  assert.match(agenda.content, /Ordinary/)
  assert.match(agenda.content, /SHINYs in 13/)
  const reminders = result("daily-reminders-from-layers", { reportDate: first, minutesUntilReset: 10 })
  assert.deepEqual(reminders.dayReminders, ["• SHINYs in 13"])
})
