import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs"
import { resolve, join, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { applyJsonPointerOverride, normalizeEventOperations } from "../lib/serenity-engine/event-operations"
import { deepMergeJson } from "../lib/serenity-engine/composition"
import { diffEventToJsonPointers } from "../lib/event-operation-diff"
import { recipes } from "./consolidate-reporting-events"
import { cycleFamilies } from "./reporting-cycle-families"
import { overlapFamilies } from "./reporting-overlap-families"

export type ReportingFamily = {
  name: string
  baseId: string
  memberIds: string[]
  merge: (events: Record<string, any>, tagConfig: any, tag: string) => any
}
type TagDocuments = { config: any; events: any }
export type ReportingTree = Record<string, TagDocuments>

function apply(events: Record<string, any>, document: any) {
  const result = { ...events }
  const ops = normalizeEventOperations(document)
  for (const [id, event] of Object.entries(ops.ownedEventsById)) result[id] = event
  for (const [id, patch] of Object.entries(ops.inheritedOverridesById)) {
    if (result[id]) result[id] = applyJsonPointerOverride(result[id], patch)
  }
  for (const id of ops.inheritedDeletedIds) delete result[id]
  return result
}

export function consolidateReportingTree(input: ReportingTree, families: ReportingFamily[]) {
  const output: ReportingTree = structuredClone(input)
  const report: { tag: string; family: string; removedIds: string[] }[] = []
  const completed = new Set<string>()
  const visiting = new Set<string>()
  function process(tag: string) {
    if (completed.has(tag)) return
    if (visiting.has(tag)) throw new Error("Circular ancestry at " + tag)
    visiting.add(tag)
    const own = input[tag]
    const parents: string[] = [...(own.config.parents ?? [])].reverse()
    for (const parent of parents) {
      if (!input[parent]) throw new Error("Missing parent " + parent)
      process(parent)
    }
    let originalLower: Record<string, any> = {}
    let newLower: Record<string, any> = {}
    let config: any = {}
    for (const parent of parents) {
      config = deepMergeJson(config, input[parent].config)
      originalLower = apply(originalLower, input[parent].events)
      newLower = apply(newLower, output[parent].events)
    }
    config = deepMergeJson(config, own.config)
    const effective = apply(originalLower, own.events)
    const retired = new Set(families.flatMap(f => [f.baseId, ...f.memberIds]))
    const operations = own.events.operations.filter((op: any) => !retired.has(op.id ?? op.event?.id))
    for (const family of families) {
      if (![family.baseId, ...family.memberIds].some(id => effective[id] || newLower[id])) continue
      const merged = family.memberIds.some(id => effective[id])
        ? family.merge(effective, config, tag) : effective[family.baseId]
      const baseline = newLower[family.baseId]
      const owned = own.events.operations.some((op: any) => op.kind === "owned" && op.event.id === family.baseId)
      if (!merged) {
        if (baseline) operations.push({ kind: "delete", id: family.baseId })
      } else if (owned || !baseline) {
        operations.push({ kind: "owned", event: merged })
      } else {
        const delta = diffEventToJsonPointers(baseline, merged)
        if (delta) operations.push({ kind: "override", id: family.baseId, set: delta.set,
          ...(delta.remove.length ? { remove: delta.remove } : {}) })
      }
      const removedIds = family.memberIds.filter(id => own.events.operations.some((op: any) => (op.id ?? op.event?.id) === id))
      if (removedIds.length) report.push({ tag, family: family.name, removedIds })
    }
    output[tag].events = { ...own.events, operations }
    normalizeEventOperations(output[tag].events)
    completed.add(tag)
    visiting.delete(tag)
  }
  for (const tag of Object.keys(input)) process(tag)
  return { tags: output, report }
}

export function loadReportingTree(root: string): ReportingTree {
  const tree: ReportingTree = {}
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || /^archive/i.test(entry.name)) continue
    const configPath = join(root, entry.name, "conf.json")
    const eventsPath = join(root, entry.name, "events.json")
    if (!existsSync(configPath) || !existsSync(eventsPath)) continue
    tree[entry.name] = { config: JSON.parse(readFileSync(configPath, "utf8").replace(/^\uFEFF/, "")),
      events: JSON.parse(readFileSync(eventsPath, "utf8").replace(/^\uFEFF/, "")) }
  }
  return tree
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const confDir = resolve(args[0] ?? "public/conf")
  const outDir = args[1] && resolve(args[1])
  if (outDir && (outDir === confDir || outDir.startsWith(confDir + sep))) {
    throw new Error("Choose a separate output directory to preserve the source snapshot")
  }
  const original = loadReportingTree(confDir)
  const result = consolidateReportingTree(original, [...recipes, ...overlapFamilies, ...cycleFamilies])
  for (const item of result.report) console.log(item.tag + ": " + item.family + " retired " + item.removedIds.length + " entries")
  for (const [tag, doc] of Object.entries(result.tags)) {
    if (JSON.stringify(doc.events) === JSON.stringify(original[tag].events)) continue
    console.log((outDir ? "Writing " : "Would write ") + tag + "/events.json")
    if (outDir) {
      mkdirSync(join(outDir, tag), { recursive: true })
      writeFileSync(join(outDir, tag, "events.json"), JSON.stringify(doc.events, null, 2) + "\n")
      writeFileSync(join(outDir, tag, "conf.json"), JSON.stringify(doc.config, null, 2) + "\n")
    }
  }
}
