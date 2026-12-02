import assert from "node:assert/strict"
import test from "node:test"
import { overlapFamilies } from "./reporting-overlap-families"

function merged(name: string, patches: Record<number, Record<string, any>>) {
  const family = overlapFamilies.find(item => item.name === name)!
  const ids = [family.baseId, ...family.memberIds]
  const events = Object.fromEntries(ids.map((id, index) => [id, {
    id, title: `title-${index}`, archived: false, includeOnWebsite: index === 0,
    includeInBriefing: index === 0, remindTomorrow: index === 1, remindEndOfDay: index === 0,
    recurrence: { type: "weeks", startTag: "main", startOffset: 0, daysOfWeek: index === 0 ? ["sunday"] : ["monday"] },
    ...patches[index],
  }]))
  return family.merge(events, {}, "main")
}

test("Glittering preserves final-only descendants and explicitly expands automation", () => {
  const result = merged("Glittering Market", { 0: { archived: true }, 1: { archived: true } })
  assert.equal(result.archived, false)
  assert.equal(result.automation.variant, "event")
  assert.deepEqual(result.exceptions.find((rule: any) => rule.action === "cancel").weekdays, ["tuesday", "wednesday", "thursday", "friday", "saturday"])
  assert.equal(result.exceptions.find((rule: any) => rule.id === "reporting-glitter-final").changes.title, "title-2")
})

test("Halloween first reminder does not replace public or end-of-day title", () => {
  const result = merged("Halloween Check-in", { 0: { exceptions: [{ id: "authored", when: "date", action: "cancel", date: "2026-10-31" }] } })
  const changes = result.exceptions[0].changes
  assert.equal(changes.tomorrowTitle, "title-1")
  assert.equal(changes.title, undefined)
  assert.equal(changes.remindEndOfDay, true)
  assert.equal(result.exceptions.at(-1).id, "authored")
})

test("Bounty final reminder retains public title", () => {
  const result = merged("Bounty Hunter", {})
  assert.equal(result.title, "title-0")
  assert.equal(result.exceptions[0].changes.endOfDayTitle, "title-1")
  assert.equal(result.exceptions[0].changes.title, undefined)
})

test("Canyon retains only surviving weekdays and merges duplicate Monday reminder flags", () => {
  const result = merged("Canyon registration", { 0: { archived: true }, 2: { remindTomorrow: false } })
  assert.deepEqual(result.recurrence.daysOfWeek, ["monday"])
  assert.equal(result.exceptions[0].changes.title, "title-1")
  assert.equal(result.exceptions[0].changes.remindTomorrow, true)
  const regularOnly = merged("Canyon registration", { 0: { archived: true }, 1: { archived: true } })
  assert.equal(regularOnly.exceptions[0].changes.title, "title-2")
})
