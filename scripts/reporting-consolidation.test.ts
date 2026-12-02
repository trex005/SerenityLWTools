import assert from "node:assert/strict"
import test from "node:test"
import { consolidateReportingTree, type ReportingFamily, type ReportingTree } from "./reporting-consolidation"
import { mergeReportingWeekdays } from "./consolidate-reporting-events"
import { cycleFamilies } from "./reporting-cycle-families"
import { overlapFamilies } from "./reporting-overlap-families"
import { resolveExceptions } from "../lib/serenity-engine/exceptions"
import { addDateKeyDays } from "../lib/serenity-engine/core"
import { applyJsonPointerOverride, normalizeEventOperations } from "../lib/serenity-engine/event-operations"

const config = { tags: { main: { startDate: "2026-11-30" } } }
const event = (id: string, daysOfWeek = ["monday"], extra: any = {}) => ({ id, title: id, archived: false,
  recurrence: { type: "weeks", startTag: "main", startOffset: 0, onPeriods: 1, offPeriods: 0, daysOfWeek }, ...extra })
const doc = (...operations: any[]) => ({ schemaVersion: 2, operations })
const owned = (value: any) => ({ kind: "owned", event: value })
const family: ReportingFamily = { name: "pair", baseId: "a", memberIds: ["b"],
  merge: (events, conf) => mergeReportingWeekdays(events, conf, "a", ["a", "b"]) }
function effective(tree: ReportingTree, tag: string): Record<string, any> {
  let result: Record<string, any> = {}
  for (const parent of [...(tree[tag].config.parents ?? [])].reverse()) Object.assign(result, effective(tree, parent))
  const ops = normalizeEventOperations(tree[tag].events)
  Object.assign(result, ops.ownedEventsById)
  for (const [id, patch] of Object.entries(ops.inheritedOverridesById)) if (result[id]) result[id] = applyJsonPointerOverride(result[id], patch)
  for (const id of ops.inheritedDeletedIds) delete result[id]
  return result
}

test("inherited member overrides and archive choices transfer, retired operations disappear, inputs stay immutable", () => {
  const input: ReportingTree = {
    main: { config, events: doc(owned(event("a")), owned(event("b", ["tuesday"], { remindTomorrow: true })), owned(event("unrelated"))) },
    child: { config: { parents: ["main"] }, events: doc({ kind: "override", id: "b", set: { "/title": "Child title", "/archived": true } }) },
  }
  const snapshot = structuredClone(input)
  const result = consolidateReportingTree(input, [family]).tags
  assert.deepEqual(input, snapshot)
  for (const documents of Object.values(result)) assert.ok(documents.events.operations.every((op: any) => (op.id ?? op.event?.id) !== "b"))
  assert.deepEqual(effective(result, "child").unrelated, effective(input, "child").unrelated)
  const merged = effective(result, "child").a
  assert.equal(resolveExceptions(merged, "2026-12-01", config).length, 0)
  assert.equal(resolveExceptions(merged, "2026-11-30", config).length, 1)
  assert.deepEqual(consolidateReportingTree(result, [family]).tags, result)
})

test("active child reporting fields survive transfer to inherited base", () => {
  const input: ReportingTree = {
    main: { config, events: doc(owned(event("a")), owned(event("b", ["tuesday"]))) },
    child: { config: { parents: ["main"] }, events: doc({ kind: "override", id: "b", set: { "/title": "Child title", "/remindTomorrow": true } }) },
  }
  const merged = effective(consolidateReportingTree(input, [family]).tags, "child").a
  const occurrence = resolveExceptions(merged, "2026-12-01", config)[0]
  assert.equal(occurrence.title, "Child title")
  assert.equal(occurrence.remindTomorrow, true)
})

test("deleted inherited base remains deleted after consolidation", () => {
  const input: ReportingTree = {
    main: { config, events: doc(owned(event("a")), owned(event("b", ["tuesday"]))) },
    child: { config: { parents: ["main"] }, events: doc({ kind: "delete", id: "a" }, { kind: "delete", id: "b" }) },
  }
  assert.equal(effective(consolidateReportingTree(input, [family]).tags, "child").a, undefined)
})

test("Storm repeats every three weeks with Sunday final; 3v3 final is day fourteen of two-on one-off", () => {
  for (const [index, family] of cycleFamilies.entries()) {
    const base = event(family.baseId, index ? ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] : ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"])
    base.recurrence.onPeriods = index ? 2 : 1
    base.recurrence.offPeriods = index ? 1 : 2
    const final = event(family.memberIds[0], ["sunday"], { title: "FINAL", remindTomorrow: true })
    const merged = family.merge({ [base.id]: base, [final.id]: final }, config, "main")
    for (let offset = 0; offset < 63; offset++) {
      const date = addDateKeyDays("2026-11-30", offset)
      const occurrences = resolveExceptions(merged, date, config)
      const cycleDay = offset % 21
      assert.equal(occurrences.length, cycleDay < (index ? 14 : 7) ? 1 : 0, `${family.name} ${date}`)
      if (occurrences.length) assert.equal(occurrences[0].title === "FINAL", cycleDay === (index ? 13 : 6), `${family.name} final ${date}`)
    }
  }
})

test("overlap recipes preserve source records and authored date exceptions after generated defaults", () => {
  for (const family of overlapFamilies) {
    const events = Object.fromEntries([family.baseId, ...family.memberIds].map(id => [id, event(id, ["monday"])]))
    events[family.baseId].exceptions = [{ id: "authored", when: "date", date: "2026-12-01", action: "change", changes: { title: "Authored" } }]
    const before = structuredClone(events)
    const merged = family.merge(events, config, "main")
    assert.deepEqual(events, before)
    assert.equal(merged.exceptions.at(-1).id, "authored")
  }
})

test("safe weekday merge preserves unequal inclusive boundaries and all-archived families", () => {
  const a = event("a", ["monday"])
  const b = event("b", ["tuesday"])
  Object.assign(a.recurrence, { startOffset: 0, endOffset: 14 })
  Object.assign(b.recurrence, { startOffset: 8, endOffset: 8 })
  const merged = mergeReportingWeekdays({ a, b }, config, "a", ["a", "b"])
  for (let offset = -1; offset <= 16; offset++) {
    const date = addDateKeyDays("2026-11-30", offset)
    assert.equal(resolveExceptions(merged, date, config).length,
      resolveExceptions(a, date, config).length + resolveExceptions(b, date, config).length, date)
  }
  a.archived = b.archived = true
  assert.equal(mergeReportingWeekdays({ a, b }, config, "a", ["a", "b"]).archived, true)
})

test("cycle final authored exceptions survive retiring the final template", () => {
  const family = cycleFamilies[0]
  const base = event(family.baseId)
  const final = event(family.memberIds[0], ["sunday"], { exceptions: [
    { id: "final-edit", when: "date", date: "2026-12-06", action: "change", changes: { title: "Authored final" } },
  ] })
  const merged = family.merge({ [base.id]: base, [final.id]: final }, config, "main")
  assert.equal(resolveExceptions(merged, "2026-12-06", config)[0].title, "Authored final")
})
