import assert from "node:assert/strict"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { dateKeyToDay } from "../lib/serenity-engine/core"
import type { EventOperationsDocument } from "../lib/serenity-engine/event-operations"
import { legacyShinysPhase } from "../lib/shinys-migration"
import { applyShinysMigration, planShinysMigration } from "./migrate-shinys"

test("migrates six templates offline with stable IDs, controls, exclusions and inherited deletions", t => {
  const dir = mkdtempSync(join(tmpdir(), "shinys-migrate-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const read = (name: string) => readFileSync(join(dir, name), "utf8")
  const write = (name: string, value: unknown) => writeFileSync(join(dir, name), JSON.stringify(value))
  for (const tag of ["main", "server1901"]) {
    mkdirSync(join(dir, tag))
    for (const name of ["conf.json", "events.json"]) cpSync(join("public/conf", tag, name), join(dir, tag, name))
  }
  const groups = [[993, 998], [1898, 1903]]
  write("server_groups.json", groups)
  const originalMain = read("main/events.json")
  assert.throws(() => planShinysMigration(dir), /servers\.json/)
  write("servers.json", [])
  assert.throws(() => planShinysMigration(dir), /No usable server start dates/)
  assert.equal(read("main/events.json"), originalMain)
  const records = groups.flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, i) => ({
    id: String(first + i), timestamp: String(7200000 + 86400000 * i),
  })))
  write("servers.json", records)
  const plan = planShinysMigration(dir)
  assert.equal(plan.length, 4)
  assert.equal(read("main/events.json"), originalMain)
  applyShinysMigration(plan)
  assert.deepEqual(planShinysMigration(dir), [])
  assert.equal(read("servers.json"), JSON.stringify(records))
  for (const tag of ["main", "server1901"]) {
    const settings = JSON.parse(read(`${tag}/conf.json`)).shinys
    assert.deepEqual(settings.excludedServers, [])
    assert.equal(settings.serverId, tag === "main" ? 996 : 1901)
    assert.deepEqual(settings.snapshot.skipped, [])
    const document: EventOperationsDocument = JSON.parse(read(`${tag}/events.json`))
    const original: EventOperationsDocument = JSON.parse(readFileSync(join("public/conf", tag, "events.json"), "utf8"))
    assert.equal(document.operations.length, original.operations.length)
    const phases = []
    for (const [i, op] of document.operations.entries()) {
      const previous = original.operations[i]
      if (op.kind !== "owned" || previous.kind !== "owned" || legacyShinysPhase(op.event.id) === undefined) {
        assert.deepEqual(op, previous)
        continue
      }
      const { title, recurrence, shinysPhase, ...controls } = op.event
      const { title: oldTitle, recurrence: oldRecurrence, shinysPhase: oldPhase, ...oldControls } = previous.event
      assert.deepEqual(controls, oldControls)
      assert.match(title, /^SHINYs in /)
      assert.doesNotMatch(title, new RegExp(`\\b${settings.serverId}\\b`))
      const anchor = JSON.parse(read(`${tag}/conf.json`)).tags[tag].startDate
      const oldOffset = (oldRecurrence as { startOffset: number }).startOffset
      assert.equal(shinysPhase, (dateKeyToDay(anchor) + oldOffset) % 3)
      assert.equal((recurrence as { startOffset: number }).startOffset, oldOffset % 3)
      phases.push(shinysPhase)
    }
    assert.deepEqual(phases.sort(), [0, 1, 2])
  }
})
