import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { addDateKeyDays, resolveRecurrenceDateKey } from "../lib/serenity-engine/core"
import { applyEventRotationsMigration, planEventRotationsMigration } from "./migrate-event-rotations"

const tags = ["main", "server1901", "1901rwn"]
function fixture(run: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "serenity-rotations-"))
  try {
    for (const tag of tags) {
      mkdirSync(join(dir, tag))
      for (const file of ["conf.json", "events.json"]) {
        const document = JSON.parse(readFileSync(resolve("public/conf", tag, file), "utf8"))
        if (file === "conf.json") delete document.eventRotations
        else {
          for (const operation of document.operations) if (operation.event) delete operation.event.automation
          // This historical migration must still cover the retired final-day template.
          if (tag === "1901rwn" && !document.operations.some((op: any) => op.event?.id === "92893585-69e4-4b01-bb25-2f4ede6ae5b5")) {
            document.operations.push({ kind: "owned", event: {
              id: "92893585-69e4-4b01-bb25-2f4ede6ae5b5", title: "Bounty Hunter - FINAL DAY",
              recurrence: { type: "days", startTag: "1901rwn", startOffset: 371, endOffset: 371,
                onPeriods: 1, offPeriods: 0, daysOfWeek: ["sunday"] },
            } })
          }
        }
        writeFileSync(join(dir, tag, file), JSON.stringify(document))
      }
    }
    run(dir)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
const read = (dir: string, tag: string, file = "conf.json") => JSON.parse(readFileSync(join(dir, tag, file), "utf8"))
const write = (dir: string, tag: string, value: unknown, file = "conf.json") => writeFileSync(join(dir, tag, file), JSON.stringify(value))

test("migration marks known owned rows, preserves authored data and operations, and is idempotent", () => fixture(dir => {
  const originals = Object.fromEntries(tags.map(tag => [tag, read(dir, tag, "events.json")]))
  const before = readFileSync(join(dir, "main", "events.json"), "utf8")
  const plan = planEventRotationsMigration(dir)
  assert.equal(readFileSync(join(dir, "main", "events.json"), "utf8"), before, "preview is read only")
  applyEventRotationsMigration(plan)
  assert.deepEqual(planEventRotationsMigration(dir), [])
  for (const tag of tags) {
    const migrated = read(dir, tag, "events.json")
    const stripped = structuredClone(migrated)
    for (let i = 0; i < stripped.operations.length; i++) {
      if (stripped.operations[i].kind === "owned" && !Object.hasOwn(originals[tag].operations[i].event, "automation")) delete stripped.operations[i].event.automation
    }
    assert.deepEqual(stripped, originals[tag])
  }
  const rwn = read(dir, "1901rwn", "events.json").operations.find((op: any) => op.event?.id === "92893585-69e4-4b01-bb25-2f4ede6ae5b5").event
  assert.deepEqual(rwn.automation, { type: "hot-deal", event: "bountyHunter", variant: "final-day" })
  assert.equal(addDateKeyDays(read(dir, "1901rwn").tags["1901rwn"].startDate, rwn.recurrence.startOffset), "2026-10-25")
  const main = read(dir, "main")
  assert.equal(resolveRecurrenceDateKey("main", main.eventRotations.hotDeals.startOffset, main), "2026-07-06")
  assert.equal(main.eventRotations.hotDeals.week, 2)
  assert.equal(resolveRecurrenceDateKey("main", main.eventRotations.alternating.startOffset, main), "2025-03-03")
  const server = read(dir, "server1901")
  assert.equal(resolveRecurrenceDateKey("server1901", server.eventRotations.hotDeals.startOffset, server), "2026-10-12")
  assert.equal(server.eventRotations.hotDeals.season, 3)
  assert.equal(resolveRecurrenceDateKey("server1901", server.eventRotations.alternating.startOffset, server), "2025-10-20")
  // Frozen upstream s3 metadata; old currentWeek is deliberately not consulted.
  assert.equal(new Date(1791771000000 - 7200000).toISOString().slice(0, 10), "2026-10-12")
}))

test("defaults respect existing settings, explicit disable and explicit event opt-out", () => fixture(dir => {
  const config = read(dir, "main")
  config.eventRotations = { hotDeals: null, alternating: { startTag: "main", startOffset: 0, first: "trial" } }
  write(dir, "main", config)
  const events = read(dir, "main", "events.json")
  const row = events.operations.find((op: any) => op.event?.id === "ev-1739556688004")
  row.event.automation = null
  write(dir, "main", events, "events.json")
  applyEventRotationsMigration(planEventRotationsMigration(dir))
  assert.deepEqual(read(dir, "main").eventRotations, config.eventRotations)
  assert.equal(read(dir, "main", "events.json").operations.find((op: any) => op.event?.id === row.event.id).event.automation, null)
}))

test("reference offsets derive from actual start dates and missing dates fail before writes", () => fixture(dir => {
  const config = read(dir, "main")
  delete config.eventRotations
  config.tags.main.startDate = "2024-10-11"
  write(dir, "main", config)
  const plan = planEventRotationsMigration(dir)
  const migrated = JSON.parse(plan.find(item => item.path === join(dir, "main", "conf.json"))!.next)
  assert.equal(migrated.eventRotations.hotDeals.startOffset, 633)
  delete config.tags.main.startDate
  write(dir, "main", config)
  assert.throws(() => planEventRotationsMigration(dir), /Missing calendar start date/)
}))

test("apply rejects an edited preview before writing any planned file", () => fixture(dir => {
  const plan = planEventRotationsMigration(dir)
  const first = readFileSync(plan[0].path, "utf8")
  writeFileSync(plan[plan.length - 1].path, "{}")
  assert.throws(() => applyEventRotationsMigration(plan), /File changed since preview/)
  assert.equal(readFileSync(plan[0].path, "utf8"), first)
}))
