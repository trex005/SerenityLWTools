import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { normalizeLegacyEvent } from "../lib/serenity-engine/legacy-event-exceptions"
import { migrateEventExceptionsDocument, planEventExceptionsMigration, applyEventExceptionsMigration } from "./migrate-event-exceptions"

test("legacy inclusion booleans, hidden patches and explicit false changes survive", () => {
  const event = normalizeLegacyEvent<Record<string, any>>({ id: "e", variations: { monday: { hidden: true }, tuesday: { hidden: false, includeInBriefing: false, isAllDay: true } }, dateOverrides: { "2026-12-02": { description: "", remindTomorrow: false } }, dateIncludeOverrides: { "2026-12-03": true, "2026-12-04": false } })
  assert.deepEqual(event.exceptions, [
    { id: "legacy-inclusion-2026-12-03", when: "date", date: "2026-12-03", action: "include" },
    { id: "legacy-inclusion-2026-12-04", when: "date", date: "2026-12-04", action: "cancel" },
    { id: "legacy-weekday-monday", when: "weekday", weekdays: ["monday"], action: "cancel" },
    { id: "legacy-weekday-tuesday", when: "weekday", weekdays: ["tuesday"], action: "change", changes: { isAllDay: true, includeInBriefing: false } },
    { id: "legacy-date-2026-12-02", when: "date", date: "2026-12-02", action: "change", changes: { description: "", remindTomorrow: false } },
  ])
  assert.equal("variations" in event, false)
  assert.deepEqual(normalizeLegacyEvent(event), event)
})

test("existing canonical exceptions are authoritative, including an empty list", () => {
  for (const exceptions of [[], [{ id: "authored", when: "final", action: "cancel" }]]) {
    assert.deepEqual(normalizeLegacyEvent({ id: "e", exceptions, variations: { monday: { hidden: true } } }), { id: "e", exceptions })
  }
})

test("owned and legacy formats convert without changing inherited operations or metadata", () => {
  const event = { id: "e", title: "Event", variations: {} }
  const override = { kind: "override", id: "parent", set: { "/title": "Custom" } }
  assert.deepEqual(migrateEventExceptionsDocument({ schemaVersion: 2, updated: "saved", operations: [{ kind: "owned", event }, override] }), { schemaVersion: 2, updated: "saved", operations: [{ kind: "owned", event: { id: "e", title: "Event" } }, override] })
  assert.deepEqual(migrateEventExceptionsDocument({ events: [event], updated: "saved" }), { events: [{ id: "e", title: "Event" }], updated: "saved" })
  assert.deepEqual(migrateEventExceptionsDocument([event]), [{ id: "e", title: "Event" }])
})

test("preview excludes archives, checks stale plans, and applying is repeatable", () => {
  const root = mkdtempSync(join(tmpdir(), "exception-migration-test-"))
  try {
    for (const tag of ["main", "archive-2026-08-23"]) {
      mkdirSync(join(root, tag))
      writeFileSync(join(root, tag, "events.json"), JSON.stringify({ events: [{ id: "e", variations: {} }] }))
    }
    const archive = readFileSync(join(root, "archive-2026-08-23", "events.json"), "utf8")
    const changes = planEventExceptionsMigration(root)
    assert.equal(changes.length, 1)
    writeFileSync(changes[0].path, changes[0].original + " ")
    assert.throws(() => applyEventExceptionsMigration(changes), /changed since preview/)
    applyEventExceptionsMigration(planEventExceptionsMigration(root))
    assert.equal(planEventExceptionsMigration(root).length, 0)
    assert.equal(readFileSync(join(root, "archive-2026-08-23", "events.json"), "utf8"), archive)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
