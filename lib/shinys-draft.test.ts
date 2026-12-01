import assert from "node:assert/strict"
import { test } from "node:test"
import { applyShinysDraft, parseExcludedServers, refreshShinysDraft } from "./shinys-draft"
import { calculateShinysSnapshot } from "./serenity-engine/shinys"

const groups = [[21, 24]]
const servers = [{ id: "21", timestamp: "7200000" }, { id: 22, timestamp: 93600000 }]
const snapshot = calculateShinysSnapshot(21, groups, servers)
const parents = [{ config: { shinys: { serverId: 21, excludedServers: [23], snapshot } } }]
const fetchSources: typeof fetch = async (url) =>
  Response.json(String(url).includes("/server_groups.json?") ? groups : servers)

test("refresh inherits matching snapshot and writes only fields owned by the selected tag", async () => {
  const published = { parents: ["root"], brand: { name: "Leaf" }, shinys: { serverId: 24, excludedServers: [24], extra: true } }
  const draft = await refreshShinysDraft(published, parents, "", "22, 22", fetchSources)
  assert.deepEqual(draft, { serverId: null, excludedServers: [22] })
  assert.deepEqual(applyShinysDraft(published, draft), { ...published, shinys: { excludedServers: [22], extra: true } })
  assert.equal(parents[0].config.shinys.serverId, 21)
  const otherTag = await refreshShinysDraft({}, [], "21", "", fetchSources)
  assert.deepEqual(otherTag, { serverId: 21, snapshot })
})

test("a child retains its refreshed snapshot when only an unpublished ancestor draft matches", async () => {
  const publishedParents = [{ config: { shinys: { serverId: 21 } } }]
  const draft = await refreshShinysDraft({}, parents, "", "", fetchSources, undefined, publishedParents)
  assert.deepEqual(draft, { snapshot })
})

test("missing records are listed and a failed refresh preserves the published snapshot", async () => {
  const published = { shinys: { serverId: 21, snapshot } }
  assert.deepEqual(snapshot.skipped, [23, 24])
  await assert.rejects(refreshShinysDraft(published, [], "20", "", fetchSources), /group/)
  await assert.rejects(refreshShinysDraft(published, [], "21", "23oops", fetchSources), /server number/)
  await assert.rejects(refreshShinysDraft(published, [], "21", "", async () => new Response(null, { status: 503 })), /503/)
  assert.deepEqual(published, { shinys: { serverId: 21, snapshot } })
})

test("parentless refresh seeds missing phases once and preserves edited rows", async () => {
  const { addMissingShinysTemplates } = await import("./shinys-templates")
  const { normalizeEventOperations } = await import("./serenity-engine/event-operations")
  const { resolveShinysSettings } = await import("./serenity-engine/shinys")
  const settings = resolveShinysSettings(parents)
  const published = normalizeEventOperations({ schemaVersion: 2, operations: [
    { kind: "owned", event: { id: "original", title: "Keep", shinysPhase: 2, archived: true } },
  ] })
  const result = addMissingShinysTemplates("newtag", "2025-01-03", settings, published, null)
  assert.deepEqual(Object.keys(result!.ownedEventsById), ["shinys-newtag-0", "shinys-newtag-1"])
  assert.equal(result!.ownedEventsById["shinys-newtag-0"].recurrence.startTag, "newtag")
  assert.equal(addMissingShinysTemplates("newtag", "2025-01-03", settings, published, result!), undefined)
  const suppressed = { ...result!, suppressedPublishedOwnedIds: ["original"] }
  assert.equal(addMissingShinysTemplates("newtag", "2025-01-03", settings, published, suppressed), undefined)
})

test("exclusions accept individual IDs and inclusive ranges", () => {
  assert.deepEqual(parseExcludedServers("994-995, 995  1003 - 1005"), [994, 995, 1003, 1004, 1005])
  assert.throws(() => parseExcludedServers("995-994"), /range/)
  assert.throws(() => parseExcludedServers("1-999999999999"), /range/)
})
