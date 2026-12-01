import { randomUUID } from "node:crypto"
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { type EventOperationsDocument, normalizeEventOperations } from "../lib/serenity-engine/event-operations"
import { calculateShinysSnapshot, materializeShinysEvent, resolveShinysSettings } from "../lib/serenity-engine/shinys"
import { markLegacyShinysEvent } from "../lib/shinys-migration"

type FileChange = { path: string; original: string; next: string }
const readText = (path: string) => readFileSync(path, "utf8")
const parse = (text: string) => JSON.parse(text.replace(/^\uFEFF/, ""))

function planChange(path: string, original: string, next: unknown): FileChange[] {
  if (JSON.stringify(parse(original)) === JSON.stringify(next)) return []
  const newline = original.includes("\r\n") ? "\r\n" : "\n"
  const nextText = JSON.stringify(next, null, 2).replace(/\n/g, newline) + newline
  return [{ path, original, next: nextText }]
}

export function planShinysMigration(confDir: string): FileChange[] {
  const groups = parse(readText(join(confDir, "server_groups.json")))
  const servers = parse(readText(join(confDir, "servers.json")))
  const changes: FileChange[] = []
  const layers = []
  for (const [tag, defaultServerId] of [["main", 996], ["server1901", 1901]] as const) {
    const configPath = join(confDir, tag, "conf.json")
    const configText = readText(configPath)
    const config = parse(configText)
    const serverId = config.shinys?.serverId ?? defaultServerId
    const snapshot = calculateShinysSnapshot(serverId, groups, servers)
    if (!snapshot.phases.some(phase => phase.length)) {
      throw new Error(`No usable server start dates in group ${snapshot.group.join("-")} for ${tag}`)
    }
    const shinys = {
      ...config.shinys, serverId, excludedServers: config.shinys?.excludedServers ?? [],
      snapshot,
    }
    layers.push({ config: { ...config, shinys } })
    const settings = resolveShinysSettings(layers)
    const startDate = config.tags?.[tag]?.startDate
    if (!startDate) throw new Error(`No start date for ${tag}`)
    const eventsPath = join(confDir, tag, "events.json")
    const eventsText = readText(eventsPath)
    const document: EventOperationsDocument = parse(eventsText)
    normalizeEventOperations(document)
    const phases = new Set<number>()
    const operations = document.operations.map(op => {
      if (op.kind !== "owned") return op
      const event = markLegacyShinysEvent(op.event)
      if (event.shinysPhase === undefined) return op
      if (phases.has(event.shinysPhase)) throw new Error(`Duplicate SHINYs phase ${event.shinysPhase} in ${tag}`)
      phases.add(event.shinysPhase)
      return { ...op, event: materializeShinysEvent(event, event.shinysPhase, tag, startDate, settings) }
    })
    if (![0, 1, 2].every(phase => phases.has(phase))) throw new Error(`Missing owned SHINYs template in ${tag}`)
    changes.push(...planChange(configPath, configText, { ...config, shinys }))
    changes.push(...planChange(eventsPath, eventsText, { ...document, operations }))
  }
  return changes
}

// Per-file atomic replacement makes an interrupted migration safe to rerun.
export function applyShinysMigration(changes: FileChange[]) {
  for (const change of changes) {
    if (readText(change.path) !== change.original) throw new Error(`File changed since preview: ${change.path}`)
    const temp = join(dirname(change.path), `.shinys-${randomUUID()}.tmp`)
    try {
      writeFileSync(temp, change.next, { flag: "wx" })
      renameSync(temp, change.path)
    } finally {
      rmSync(temp, { force: true })
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2)
    let dir = "public/conf"
    let apply = false
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "--apply") apply = true
      else if (args[i] === "--conf-dir" && args[i + 1] && !args[i + 1].startsWith("--")) dir = args[++i]
      else throw new Error("Usage: migrate:shinys [--conf-dir <path>] [--apply]")
    }
    const changes = planShinysMigration(resolve(dir))
    if (apply) applyShinysMigration(changes)
    for (const change of changes) console.log(`${apply ? "Updated" : "Would update"} ${change.path}`)
    console.log(`${changes.length} changed file(s).${apply ? "" : " Dry run. Use --apply to write."}`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
