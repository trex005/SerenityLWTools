import assert from "node:assert/strict"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { applyShinysMigration, planShinysMigration } from "../scripts/migrate-shinys"
import { loadDateScopedConfiguration } from "./date-scoped-config"
import { addDateKeyDays } from "./serenity-engine/core"
import { generateAgendaFromLayers, invoke } from "./serenity-engine"
import { normalizeEventOperations } from "./serenity-engine/event-operations"

const tags = ["main", "server1901", "server996", "1901rwn", "996serenity"]
const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8"))
const writeJson = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value))

function authoredFields(event: Record<string, unknown>) {
  const { shinysPhase, title, recurrence, ...fields } = event
  return fields
}

test("migrated production lineages show the same daily SHINYs in Agenda and the numeric engine query", async t => {
  const dir = mkdtempSync(join(tmpdir(), "serenity-shinys-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const tag of tags) {
    mkdirSync(join(dir, tag))
    for (const file of ["conf.json", "events.json"]) {
      copyFileSync(join("public", "conf", tag, file), join(dir, tag, file))
    }
  }
  const groups = [[994, 1000], [1899, 1905]]
  writeJson(join(dir, "server_groups.json"), groups)
  // Each group's first server opens on phase zero, followed by phases one and two.
  const servers = groups.flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, i) => ({
    id: String(first + i), timestamp: String(Date.UTC(1970, 0, 1 + i, 2)),
  })))
  writeJson(join(dir, "servers.json"), servers)
  const owned = (tag: string) => normalizeEventOperations(readJson(join(dir, tag, "events.json"))).ownedEventsById
  const before = Object.fromEntries(["main", "server1901"].map(tag => [tag, owned(tag)]))
  applyShinysMigration(planShinysMigration(dir))
  assert.deepEqual(planShinysMigration(dir), [])
  for (const [tag, originals] of Object.entries(before)) {
    const migrated = owned(tag)
    const templates = Object.values(migrated).filter(event => event.shinysPhase !== undefined)
    assert.equal(templates.length, 3)
    for (const event of templates) {
      assert.deepEqual(authoredFields(event), authoredFields(originals[String(event.id)]))
    }
    for (const event of Object.values(originals).filter(event => /^VS:.*SHINYs/i.test(String(event.title)))) {
      assert.deepEqual(migrated[String(event.id)], event)
    }
  }
  const mockFetch: typeof fetch = async input => {
    const path = new URL(String(input), "https://fixture.invalid").pathname.replace(/^\/conf\//, "")
    return Response.json(readJson(join(dir, path)))
  }
  for (const scenario of [
    { tag: "1901rwn", parent: "server1901", start: "2025-10-19", firstPhase: 1, firstServer: 1899 },
    { tag: "996serenity", parent: "main", start: "2024-10-10", firstPhase: 2, firstServer: 994 },
  ]) {
    const { tag, parent, start, firstPhase, firstServer } = scenario
    // Offsets 0, 3 and 6 are phase zero. Offset 2 is always the home server.
    const phaseIds = [[firstServer, firstServer + 3, firstServer + 6], [firstServer + 1, firstServer + 4], [firstServer + 5]]
    for (const excludeFirst of [false, true]) {
      if (excludeFirst) {
        const file = join(dir, parent, "conf.json")
        const config = readJson(file)
        config.shinys.excludedServers = [firstServer]
        writeJson(file, config)
      }
      const { layers } = await loadDateScopedConfiguration(tag, { fetchImpl: mockFetch })
      for (let offset = -1; offset < 6; offset++) {
        const date = addDateKeyDays(start, offset)
        const expected = offset < 0 ? [] : phaseIds[(firstPhase + offset) % 3].filter(id => !excludeFirst || id !== firstServer)
        const reply = JSON.parse(invoke(JSON.stringify({ operation: "shinys-for-date", input: { layers, localTag: tag, date } })))
        const context = `${tag} ${date} (parent exclusion ${excludeFirst})`
        assert.equal(reply.ok, true, reply.error)
        assert.deepEqual(reply.result.servers, expected, context)
        const agenda = generateAgendaFromLayers({ layers, localTag: tag, startDate: date, endDate: date })
        const rows = agenda.content.split("\n").filter(line => /^- (?:SHINYs\b|No SHINYs\b)/.test(line))
        assert.deepEqual(rows, offset < 0 ? [] : [`- SHINYs in ${expected.join(", ")}`], context)
      }
    }
  }
})
