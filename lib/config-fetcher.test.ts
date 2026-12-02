import { strict as assert } from "node:assert"
import { after, test } from "node:test"

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>()
  get length() { return this.values.size }
  clear() { this.values.clear() }
  getItem(key: string) { return this.values.get(key) ?? null }
  key(index: number) { return Array.from(this.values.keys())[index] ?? null }
  removeItem(key: string) { this.values.delete(key) }
  setItem(key: string, value: string) { this.values.set(key, value) }
}

const localStorage = new MemoryStorage()
let payloads: Record<string, unknown> = {}

Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    localStorage,
    location: { hostname: "example.test", pathname: "/", search: "?tag=leaf" },
  },
})

Object.defineProperty(globalThis, "fetch", {
  configurable: true,
  value: async (input: string | URL | Request) => {
    const url = new URL(String(input), "https://example.test")
    const key = url.pathname.replace(/^\/conf\//, "")
    const payload = payloads[key]
    return new Response(payload === undefined ? null : JSON.stringify(payload), {
      status: payload === undefined ? 404 : 200,
      headers: payload === undefined ? {} : { "content-type": "application/json" },
    })
  },
})

const doc = (operations: unknown[]) => ({ schemaVersion: 2, operations })
const owned = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  kind: "owned", event: { id, title, ...extra },
})

const resetPayloads = () => {
  payloads = {
    "default.json": { defaultTag: "leaf" },
    "leaf/conf.json": {
      parents: ["middle", "main"],
      tags: { leaf: { startDate: "2025-01-01" }, middle: { startDate: "2025-06-01", endDate: "2025-12-31" } },
    },
    "leaf/events.json": doc([]),
    "leaf/tips.json": { tips: [] },
    "middle/conf.json": { parents: ["main"], tags: { middle: { startDate: "2025-06-01" } } },
    "middle/events.json": doc([{ kind: "override", id: "event-1", set: { "/title": "Middle title" } }]),
    "middle/tips.json": { tips: [{ id: "tip-1", title: "Middle tip" }] },
    "main/conf.json": { parents: [], tags: { main: { startDate: "2024-01-01" } } },
    "main/events.json": doc([owned("event-1", "JSON title", { description: "Keep this field" })]),
    "main/tips.json": { tips: [{ id: "tip-1", title: "Main tip", content: "Inherited" }] },
  }
  localStorage.clear()
}

resetPayloads()
const modulePromise = import("./config-fetcher")

test("event bundles use date-aware explicit lineage and ancestor stored v2 operations", async () => {
  resetPayloads()
  localStorage.setItem("lw-tools:leaf:adminMode", "true")
  localStorage.setItem("lw-tools:main:hasAdminAccess", "true")
  localStorage.setItem("lw-tools:main:events", JSON.stringify({
    state: {
      eventOperations: {
        ownedEventsById: { "event-1": { id: "event-1", title: "Local title", description: "Keep this field" } },
        inheritedOverridesById: {}, inheritedDeletedIds: [], suppressedPublishedOwnedIds: [],
      },
    },
    version: 2,
  }))

  const { clearConfigCache, fetchComposedForTag } = await modulePromise
  clearConfigCache()
  const remote = await fetchComposedForTag("leaf")
  const local = await fetchComposedForTag("leaf", false, {
    includeAncestorLocalOverrides: true,
    currentTag: "leaf",
  })
  assert.equal(remote.events[0].title, "JSON title", "middle is inactive on the UTC-2 current date")
  assert.deepEqual(local.events[0], { id: "event-1", title: "Local title", description: "Keep this field" })
  assert.deepEqual(local.tips, [{ id: "tip-1", title: "Middle tip", content: "Inherited" }])
})

test("fetchEventsForDate exposes boundary-specific DateComposition", async () => {
  resetPayloads()
  const { fetchEventsForDate } = await modulePromise
  const active = await fetchEventsForDate("leaf", "2025-12-31")
  assert.deepEqual(active.activeSourceTags, ["main", "middle", "leaf"])
  assert.equal(active.events[0].title, "Middle title")
  const expired = await fetchEventsForDate("leaf", "2026-01-01")
  assert.deepEqual(expired.activeSourceTags, ["main", "leaf"])
  assert.equal(expired.events[0].title, "JSON title")
})

test("legacy event documents are fatal through the date-aware API", async () => {
  resetPayloads()
  payloads["middle/events.json"] = { events: [] }
  const { fetchEventsForDate } = await modulePromise
  await assert.rejects(fetchEventsForDate("leaf", "2025-12-31"), /schemaVersion 2/)
})

test("buildChildDeltaFiles exports merged leaf operations as schema version 2", async () => {
  resetPayloads()
  payloads["leaf/events.json"] = doc([{ kind: "override", id: "event-1", set: { "/title": "Published leaf" } }])
  localStorage.setItem("lw-tools:leaf:events", JSON.stringify({
    state: {
      eventOperations: {
        ownedEventsById: {},
        inheritedOverridesById: { "event-1": { set: { "/title": "Stored leaf" }, remove: ["/description"] } },
        inheritedDeletedIds: [], suppressedPublishedOwnedIds: [],
      },
    },
    version: 2,
  }))
  const { buildChildDeltaFiles, clearConfigCache } = await modulePromise
  clearConfigCache()
  const output = await buildChildDeltaFiles([], [], "leaf")
  assert.equal(output.events.schemaVersion, 2)
  assert.deepEqual(output.events.operations, [{
    kind: "override", id: "event-1", set: { "/title": "Stored leaf" }, remove: ["/description"],
  }])
  assert.deepEqual(output.config.parents, ["middle", "main"])
})

test("SHINYs drafts stay scoped to the authorized tag and publish its leaf config", async () => {
  resetPayloads()
  const { clearConfigCache, buildChildDeltaFiles, fetchEventsForDate } = await modulePromise
  const { writeShinysDraft } = await import("./scoped-storage")
  const { applyStoredShinysDraft } = await import("./stored-shinys")
  clearConfigCache()
  assert.throws(() => writeShinysDraft("leaf", { serverId: 996 }), /Command/)
  localStorage.setItem("lw-tools:leaf:adminMode", "true")
  localStorage.setItem("lw-tools:middle:adminMode", "true")
  localStorage.setItem("lw-tools:middle:hasAdminAccess", "true")
  writeShinysDraft("middle", { serverId: 996 })
  writeShinysDraft("leaf", { excludedServers: [999] })
  assert.deepEqual(applyStoredShinysDraft("middle", {}), { shinys: { serverId: 996 } })
  const leaf = await buildChildDeltaFiles([], [], "leaf")
  assert.deepEqual(leaf.config.shinys, { excludedServers: [999] })
  assert.deepEqual(leaf.config.tags, (payloads["leaf/conf.json"] as any).tags)
  const published = await fetchEventsForDate("leaf", "2025-07-01")
  assert.equal(published.tagConfig.shinys, undefined)
  localStorage.removeItem("lw-tools:leaf:adminMode")
  assert.deepEqual(applyStoredShinysDraft("middle", {}), {})
})

test("publish upgrades only owned handwritten SHINYs templates using published ancestors and the tag draft", async () => {
  resetPayloads()
  const { clearConfigCache } = await modulePromise
  const { planPublish } = await import("./publish/publisher")
  clearConfigCache()
  localStorage.setItem("lw-tools:leaf:adminMode", "true")
  const publish = async () => {
    const { files } = await planPublish({ region: "us-east-1", bucket: "fixture" }, "leaf", [])
    return (files.find(file => file.path.endsWith("/events.json"))!.value as { operations: any[] }).operations
  }
  const inherited = { kind: "override", id: "event-1", set: { "/description": "Keep inherited edit" } }
  const description = "Keep this authored description"
  const legacy = owned("e5263084-2b0f-4289-9ed1-ede774a62176", "Old manual title", { description })
  const ordinary = owned("unmanaged", "Other handwritten event")
  payloads["leaf/events.json"] = doc([legacy, ordinary, inherited])
  Object.assign(payloads["main/conf.json"] as object, { shinys: {
    serverId: 10, snapshot: { group: [10, 14], phases: [[10, 11, 12, 13], [14], []], skipped: [] },
  } })
  localStorage.setItem("lw-tools:leaf:shinys", JSON.stringify({ serverId: 90 }))
  assert.deepEqual(await publish(), [legacy, ordinary, inherited], "a different group has no usable snapshot")
  localStorage.setItem("lw-tools:leaf:shinys", JSON.stringify({ excludedServers: [11] }))
  const [upgraded, ...others] = await publish()
  assert.equal(upgraded.event.title, "SHINYs in 12-13")
  assert.equal(upgraded.event.shinysPhase, 0)
  assert.equal(upgraded.event.description, description)
  assert.equal(upgraded.event.recurrence.startTag, "leaf")
  assert.equal(upgraded.event.recurrence.startOffset, 2)
  assert.deepEqual(others, [ordinary, inherited])
  payloads["leaf/events.json"] = doc([upgraded, ordinary, inherited])
  localStorage.setItem("lw-tools:leaf:shinys", JSON.stringify({ excludedServers: [11, 12] }))
  assert.equal((await publish())[0].event.title, "SHINYs in 13")
})

test("publish builds leaf config from the latest server response", async () => {
  resetPayloads()
  const { buildChildDeltaFiles, clearConfigCache } = await modulePromise
  clearConfigCache()
  await buildChildDeltaFiles([], [], "leaf")
  Object.assign(payloads["leaf/conf.json"] as object, { brand: { name: "New brand" } })
  const result = await buildChildDeltaFiles([], [], "leaf")
  assert.deepEqual(result.config.brand, { name: "New brand" })
})

test("publish acknowledges only the same SHINYs draft after both config and events succeed", async t => {
  const { clearConfigCache } = await modulePromise
  const { publishTagChanges } = await import("./publish/publisher")
  const { S3Client, GetObjectCommand } = await import("@aws-sdk/client-s3")
  const target = { region: "us-east-1", bucket: "fixture", accessKeyId: "fixture", secretAccessKey: "fixture" }
  const key = "lw-tools:leaf:shinys"
  const original = JSON.stringify({ excludedServers: [12] })
  const edited = JSON.stringify({ excludedServers: [13] })
  const notices: string[] = []
  Object.assign(window, { dispatchEvent: (event: CustomEvent) => {
    if (event.type === "shinys-published") notices.push(event.detail.tag)
    return true
  } })
  let failure = ""
  const objects = new Map<string, string>()
  t.mock.method(S3Client.prototype, "send", async (command: any) => {
    const path = command.input.Key as string
    if (failure && path.endsWith(failure)) throw new Error("simulated failure")
    if (command instanceof GetObjectCommand) {
      const body = objects.get(path)
      if (!body) throw Object.assign(new Error(), { name: "NoSuchKey" })
      return { Body: { transformToString: async () => body } }
    }
    if (command.input.Body) objects.set(path, command.input.Body)
    return {}
  })
  for (const scenario of ["created", "unchanged", "changed draft", "events.json", "conf.json"]) {
    resetPayloads()
    clearConfigCache()
    localStorage.setItem("lw-tools:leaf:adminMode", "true")
    localStorage.setItem(key, original)
    notices.length = 0
    failure = scenario.endsWith(".json") ? scenario : ""
    const result = await publishTagChanges(target, "leaf", [], file => {
      if (file.path.endsWith("conf.json") && scenario === "changed draft") localStorage.setItem(key, edited)
    })
    const acknowledged = scenario === "created" || scenario === "unchanged"
    assert.equal(result.failed, failure ? 1 : 0)
    assert.equal(localStorage.getItem(key), acknowledged ? null : scenario === "changed draft" ? edited : original, scenario)
    assert.deepEqual(notices, acknowledged ? ["leaf"] : [], scenario)
  }
})

test("rotation drafts publish only the leaf, preserve inherit versus disabled and ignore drafts in the baseline", async () => {
  resetPayloads()
  const { clearConfigCache, buildChildDeltaFiles } = await modulePromise
  const { writeEventRotationsDraft, TAG_DATA_STORAGE_KEYS } = await import("./scoped-storage")
  const { buildEventRotationsDraft, applyEventRotationsDraft } = await import("./event-rotations-draft")
  clearConfigCache()
  assert.throws(() => writeEventRotationsDraft("leaf", { hotDeals: null }), /Command/)
  localStorage.setItem("lw-tools:leaf:adminMode", "true")
  localStorage.setItem("lw-tools:middle:adminMode", "true")
  localStorage.setItem("lw-tools:middle:hasAdminAccess", "true")
  const parent = { alternating: { startTag: "main", startOffset: 0, first: "zombie" as const } }
  writeEventRotationsDraft("middle", parent)
  writeEventRotationsDraft("leaf", { hotDeals: null })
  const result = await buildChildDeltaFiles([], [], "leaf")
  assert.deepEqual(result.config.eventRotations, { hotDeals: null })
  const baseline = await buildChildDeltaFiles([], [], "leaf", null, true)
  assert.equal(baseline.config.eventRotations, undefined)
  const published = { eventRotations: { ...parent, hotDeals: null } }
  const draft = buildEventRotationsDraft(published, { hotDeals: null })
  assert.deepEqual(draft, { alternating: { inherit: true } })
  assert.deepEqual(applyEventRotationsDraft(published, draft), { eventRotations: { hotDeals: null } })
  assert.ok(TAG_DATA_STORAGE_KEYS.includes("eventRotations"))
})

test("rotation publication preserves failed snapshots and concurrent edits", async t => {
  const { clearConfigCache } = await modulePromise
  const { publishTagChanges } = await import("./publish/publisher")
  const { S3Client, GetObjectCommand } = await import("@aws-sdk/client-s3")
  const target = { region: "us-east-1", bucket: "fixture", accessKeyId: "fixture", secretAccessKey: "fixture" }
  const key = "lw-tools:leaf:eventRotations"
  const original = JSON.stringify({ hotDeals: null })
  const edited = JSON.stringify({ alternating: null })
  Object.assign(window, { dispatchEvent: () => true })
  let failure = ""
  const objects = new Map<string, string>()
  t.mock.method(S3Client.prototype, "send", async (command: any) => {
    const path = command.input.Key as string
    if (failure && path.endsWith(failure)) throw new Error("simulated failure")
    if (command instanceof GetObjectCommand) {
      const body = objects.get(path)
      if (!body) throw Object.assign(new Error(), { name: "NoSuchKey" })
      return { Body: { transformToString: async () => body } }
    }
    if (command.input.Body) objects.set(path, command.input.Body)
    return {}
  })
  for (const scenario of ["created", "unchanged", "changed draft", "events.json", "conf.json"]) {
    resetPayloads(); clearConfigCache()
    localStorage.setItem("lw-tools:leaf:adminMode", "true")
    localStorage.setItem(key, original)
    failure = scenario.endsWith(".json") ? scenario : ""
    const result = await publishTagChanges(target, "leaf", [], file => {
      if (file.path.endsWith("conf.json") && scenario === "changed draft") localStorage.setItem(key, edited)
    })
    assert.equal(result.failed, failure ? 1 : 0)
    assert.equal(localStorage.getItem(key), scenario === "created" || scenario === "unchanged" ? null : scenario === "changed draft" ? edited : original, scenario)
  }
})

after(async () => {
  await new Promise((resolve) => setTimeout(resolve, 150))
  Reflect.deleteProperty(globalThis, "window")
  Reflect.deleteProperty(globalThis, "fetch")
})
