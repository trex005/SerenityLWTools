import { resolveExceptions } from "./exceptions"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { addDateKeyDays, eventOccursOnDate, type TagConfig } from "./core"
import { composeEventsForDate, type ConfigurationLayer } from "./composition"
import { normalizeEventOperations, type JsonObject } from "./event-operations"
import { eventAutomation, hotDealsForWeek, materializeRotatingEvent, resolveEventRotations, validateEventRotations, type EventRotations } from "./event-rotations"
import { generateAgendaFromLayers } from "./reports/agenda"

const config: TagConfig = { tags: { main: { startDate: "2025-03-03" }, leaf: { startDate: "2025-03-03" } } }
const hot = { mode: "season" as const, startTag: "main", startOffset: 0, week: 1, season: 3 }
const alternating = { startTag: "main", startOffset: 0, first: "zombie" as const }
const event = (name: string, type: "hot-deal" | "alternating" = "hot-deal", variant?: "first-day" | "final-day"): JsonObject => ({ id: name, title: name, automation: { type, event: name, ...(variant ? { variant } : {}) } })
const occurs = (item: JsonObject, rotations: EventRotations, date: string, tags = config) => eventOccursOnDate(materializeRotatingEvent(item, rotations, date, "leaf", tags), date, tags)

test("Hot Deals follows all eight source season weeks and cycles four offseason weeks", () => {
  const expected = [
    ["heroWeaponBP", "energyLootQuest"], ["bountyHunter", "heroGrowthBP", "moonstone"],
    ["heroWeaponBP", "glitteringMarket", "overlordBP", "energyLootQuest"], ["bullseye", "droneBP", "moonstone"],
    ["totalMobilisation", "energyLootQuest"], ["heroWeaponBP", "bountyHunter", "heroGrowthBP", "moonstone"],
    ["glitteringMarket", "overlordBP", "energyLootQuest"], ["bullseye", "droneBP", "moonstone"],
  ]
  expected.forEach((events, index) => assert.deepEqual(hotDealsForWeek(hot, index + 1), events))
  const off = [["totalMobilisation", "energyLootQuest"], expected[1], expected[6], expected[7]]
  for (let week = 1; week <= 12; week++) {
    assert.deepEqual(hotDealsForWeek({ ...hot, mode: "offseason" }, week), off[(week - 1) % 4])
    assert.deepEqual(hotDealsForWeek(hot, week + 8), off[(week - 1) % 4])
  }
  assert.deepEqual(hotDealsForWeek(hot, 0), [])
  assert.deepEqual(hotDealsForWeek({ ...hot, mode: "offseason" }, 0), ["bullseye", "droneBP", "moonstone"])
  assert.deepEqual(hotDealsForWeek({ ...hot, mode: "offseason" }, -3), ["totalMobilisation", "energyLootQuest"])
  assert.ok(hotDealsForWeek({ ...hot, season: 2 }, 2).includes("glitteringMarket"))
  assert.ok(!hotDealsForWeek({ ...hot, season: 2 }, 2).includes("bountyHunter"))
  assert.ok(hotDealsForWeek({ ...hot, season: 2 }, 3).includes("bountyHunter"))
  assert.ok(!hotDealsForWeek({ ...hot, season: 2 }, 3).includes("overlordBP"))
})

test("Hot Deals weekday windows and first/final day variants use server calendar", () => {
  for (const [name, week, finalDay] of [["bountyHunter", 2, 6], ["glitteringMarket", 3, 6], ["bullseye", 4, 5]] as const) {
    const monday = addDateKeyDays("2025-03-03", (week - 1) * 7)
    for (let day = 0; day < 7; day++) {
      const date = addDateKeyDays(monday, day)
      assert.equal(occurs(event(name), { hotDeals: hot }, date), day >= 1 && day <= finalDay, `${name} ${date}`)
      assert.equal(occurs(event(name, "hot-deal", "first-day"), { hotDeals: hot }, date), day === 1)
      assert.equal(occurs(event(name, "hot-deal", "final-day"), { hotDeals: hot }, date), day === finalDay)
    }
  }
})

test("reference Monday pairs Zombie Wednesday-Friday/Rampage Sunday then Trial/Doomsday", () => {
  for (let day = 0; day < 28; day++) {
    const date = addDateKeyDays("2025-03-03", day)
    const zombieWeek = Math.floor(day / 7) % 2 === 0
    for (const name of ["zombie", "trial", "rampage", "doomsday"]) {
      const matchingWeek = ["zombie", "rampage"].includes(name) === zombieWeek
      const matchingDay = ["rampage", "doomsday"].includes(name) ? day % 7 === 6 : day % 7 >= 2 && day % 7 <= 4
      assert.equal(occurs(event(name, "alternating"), { alternating }, date), matchingWeek && matchingDay, `${name} ${date}`)
    }
  }
  assert.equal(occurs(event("trial", "alternating"), { alternating: { ...alternating, first: "trial" } }, "2025-03-05"), true)
})

test("contextual tag bounds are inclusive and next day restores parent rotation", () => {
  const layers = [
    { tag: "main", config: { tags: { main: { startDate: "2025-03-03" } }, eventRotations: { alternating } } },
    { tag: "season", config: { tags: { season: { startDate: "2025-03-03", endDate: "2025-03-31" } }, eventRotations: { alternating: { ...alternating, first: "trial" } } } },
  ]
  const contextual = { tags: { ...config.tags, season: { startDate: "2025-03-10", endDate: "2025-03-16" } } }
  assert.equal(resolveEventRotations(layers, contextual, "2025-03-09").alternating?.first, "zombie")
  assert.equal(resolveEventRotations(layers, contextual, "2025-03-10").alternating?.first, "trial")
  assert.equal(resolveEventRotations(layers, contextual, "2025-03-16").alternating?.first, "trial")
  assert.equal(resolveEventRotations(layers, contextual, "2025-03-17").alternating?.first, "zombie")
})

test("a server's explicit references supersede contextual parent dates", () => {
  const layers = [
    { tag: "main", config: { tags: { main: { startDate: "2025-03-03" } }, eventRotations: { hotDeals: hot } } },
    { tag: "leaf", config: { tags: { main: { startDate: "2025-03-04" }, leaf: { startDate: "2025-03-03" } }, eventRotations: { hotDeals: { ...hot, startTag: "leaf" } } } },
  ]
  const contextual = { tags: { main: { startDate: "2025-03-04" }, leaf: { startDate: "2025-03-03" } } }
  assert.equal(resolveEventRotations(layers, contextual, "2025-03-17").hotDeals?.startTag, "leaf")
})

test("managed legacy IDs preserve editorial metadata and positive overrides cannot force wrong phases", () => {
  const original = { id: "ev-1739556688004", title: "Custom zombie", description: "Keep", order_value: 2.5, variations: { friday: { title: "Final" } }, dateIncludeOverrides: { "2025-03-12": true } }
  assert.deepEqual(eventAutomation(original), { type: "alternating", event: "zombie" })
  const result = materializeRotatingEvent(original, { alternating }, "2025-03-12", "leaf", config)
  for (const key of Object.keys(original)) assert.deepEqual(result[key], original[key as keyof typeof original])
  assert.equal(eventOccursOnDate(result, "2025-03-12", config), false)
  const hidden = materializeRotatingEvent({
    ...event("zombie", "alternating"),
    exceptions: [{ id: "cancel-wednesday", when: "date", date: "2025-03-05", action: "cancel" }],
  }, { alternating }, "2025-03-05", "leaf", config)
  assert.deepEqual(resolveExceptions(hidden, "2025-03-05", config), [])
  assert.equal(eventAutomation({ ...original, id: "custom-zombie" }), undefined)
  assert.equal(eventAutomation({ ...original, automation: null }), undefined)
})

test("local start boundary cannot create occurrences before alliance begins", () => {
  const tags = { tags: { ...config.tags, leaf: { startDate: "2025-03-06" } } }
  assert.equal(occurs(event("zombie", "alternating"), { alternating }, "2025-03-05", tags), false)
  assert.equal(occurs(event("zombie", "alternating"), { alternating }, "2025-03-06", tags), true)
  assert.throws(() => validateEventRotations({ alternating: { ...alternating, startOffset: 1 } }, config), /Monday/)
})

test("real main handwritten Zombie reference agrees with managed agenda on known dates", () => {
  const document = JSON.parse(readFileSync(new URL("../../public/conf/main/events.json", import.meta.url), "utf8"))
  const handwritten = document.operations.find((operation: any) => operation.event?.id === "ev-1739556688004").event
  const mainConfig = JSON.parse(readFileSync(new URL("../../public/conf/main/conf.json", import.meta.url), "utf8"))
  const referenceConfig: TagConfig = { tags: mainConfig.tags }
  const layers: ConfigurationLayer[] = [{ tag: "main", config: { ...mainConfig, eventRotations: { alternating: { startTag: "reference", startOffset: 0, first: "zombie" } }, tags: { ...mainConfig.tags, reference: { startDate: "2025-03-03" } } }, eventOperations: normalizeEventOperations({ schemaVersion: 2, operations: [{ kind: "owned", event: handwritten }] }) }]
  for (const [date, expected] of [["2025-03-05", true], ["2025-03-07", true], ["2025-03-08", false], ["2025-03-12", false], ["2025-03-19", true]] as const) {
    assert.equal(eventOccursOnDate(handwritten, date, referenceConfig), expected, `handwritten ${date}`)
    const composed = composeEventsForDate({ layers, date })
    assert.equal(eventOccursOnDate(composed.events[0], date, composed.tagConfig), expected, `composed ${date}`)
    const report = generateAgendaFromLayers({ layers, startDate: date, endDate: date })
    assert.equal(report.eventCount, expected ? 1 : 0, `agenda ${date}`)
  }
})

test("legacy Glittering regular stops before separate Sunday final-day marker", () => {
  const regular = { id: "fe4d455d-6f36-45b2-92c2-24c32521473f", title: "Glittering" }
  const first = { id: "6e7e34c6-751b-4ab6-8835-07550612f5a9", title: "First" }
  const final = { id: "a977dd2f-9247-4c5b-bab1-5956e0a8e974", title: "Final" }
  for (let day = 0; day < 7; day++) {
    const date = addDateKeyDays("2025-03-17", day)
    assert.equal(occurs(regular, { hotDeals: hot }, date), day >= 1 && day <= 5, `regular ${date}`)
    assert.equal(occurs(first, { hotDeals: hot }, date), day === 1, `first ${date}`)
    assert.equal(occurs(final, { hotDeals: hot }, date), day === 6, `final ${date}`)
  }
})
