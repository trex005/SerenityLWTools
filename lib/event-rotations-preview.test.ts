import assert from "node:assert/strict"
import test from "node:test"
import { rotationTitlesForDate } from "./event-rotations-preview"
import { normalizeEventOperations } from "./serenity-engine/event-operations"
import type { ConfigurationLayer } from "./serenity-engine/composition"

test("rotation preview includes only visible occurrences on the requested day", () => {
  const item = (id: string, extra = {}) => ({
    kind: "owned", event: { id, title: id, automation: { type: "alternating", event: "zombie" }, ...extra },
  })
  const layers: ConfigurationLayer[] = [{
    tag: "main",
    config: {
      parents: [], tags: { main: { startDate: "2025-03-03" } },
      eventRotations: { alternating: { startTag: "main", startOffset: 0, first: "zombie" } },
    },
    eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [
      item("visible"), item("archived", { archived: true }),
      item("website-disabled", { includeInBriefing: false }),
      item("date-hidden", { dateOverrides: { "2025-03-05": { hidden: true } } }),
      item("day-hidden", { variations: { wednesday: { hidden: true } } }),
      item("excluded", { dateIncludeOverrides: { "2025-03-05": false } }),
    ] }),
  }]
  assert.deepEqual(rotationTitlesForDate(layers, "2025-03-05", "main"), ["visible"])
  assert.deepEqual(rotationTitlesForDate(layers, "2025-03-12", "main"), [])
})
