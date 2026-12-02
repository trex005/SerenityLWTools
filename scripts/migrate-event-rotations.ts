import { randomUUID } from "node:crypto"
import { readFileSync, writeFileSync, renameSync, rmSync, mkdtempSync, truncateSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { dateKeyToDay } from "../lib/serenity-engine/core"
import { eventAutomation } from "../lib/serenity-engine/event-rotations"
import { normalizeEventOperations } from "../lib/serenity-engine/event-operations"

export type RotationFileChange = { path: string; original: string; next: string }
const parse = (value: string) => JSON.parse(value.replace(/^\uFEFF/, ""))

function change(path: string, original: string, value: unknown): RotationFileChange[] {
  if (JSON.stringify(parse(original)) === JSON.stringify(value)) return []
  const newline = original.includes("\r\n") ? "\r\n" : "\n"
  return [{ path, original, next: JSON.stringify(value, null, 2).replace(/\n/g, newline) + newline }]
}

/**
 * Seed explicit, editable references; never derive current week from stale currentWeek.
 * main: handwritten Bounty's 2026-07-07 Tuesday belongs to off-season week 2.
 * main's Zombie 2025-03-05 belongs to the Monday 2025-03-03 Zombie week.
 * server1901: servers.json s3=1791771000000 falls on Monday 2026-10-12
 * (UTC-2), season 3 week 1. 1901rwn's authored Bounty final-day offset 371
 * from 2025-10-19 is Sunday 2026-10-25, confirming season week 2.
 * The local Zombie reference is Monday 2025-10-20. It repairs the broken
 * General's Trial "1901" tag reference and aligns Sunday with that week's
 * Wed-Fri rotation. Source tables and duration rules are preserved in
 * public/conf/other_data.json hot_deals_logic_source.module_44216 and
 * server_and_season_logic_source.module_35026 (the original bundle is cpt_servers.js).
 * Existing recurrences and all authored fields stay intact for review/rollback.
 */
export function planEventRotationsMigration(confDir: string): RotationFileChange[] {
  const changes: RotationFileChange[] = []
  for (const tag of ["main", "server1901", "1901rwn"]) {
    const configPath = join(confDir, tag, "conf.json")
    const original = readFileSync(configPath, "utf8")
    const config = parse(original)
    if (tag !== "1901rwn") {
      const startDate = config.tags?.[tag]?.startDate
      if (typeof startDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) throw new Error(`Missing calendar start date for ${tag}`)
      const offset = (date: string) => dateKeyToDay(date) - dateKeyToDay(startDate)
      const defaults = tag === "main" ? {
        hotDeals: { mode: "offseason", startTag: tag, startOffset: offset("2026-07-06"), week: 2 },
        alternating: { startTag: tag, startOffset: offset("2025-03-03"), first: "zombie" },
      } : {
        hotDeals: { mode: "season", season: 3, startTag: tag, startOffset: offset("2026-10-12"), week: 1 },
        alternating: { startTag: tag, startOffset: offset("2025-10-20"), first: "zombie" },
      }
      const rotations = { ...config.eventRotations }
      for (const [key, value] of Object.entries(defaults)) {
        if (!Object.prototype.hasOwnProperty.call(rotations, key)) rotations[key] = value
      }
      changes.push(...change(configPath, original, { ...config, eventRotations: rotations }))
    }
    const eventsPath = join(confDir, tag, "events.json")
    const eventsOriginal = readFileSync(eventsPath, "utf8")
    const document = parse(eventsOriginal)
    normalizeEventOperations(document)
    const operations = document.operations.map((operation: any) => {
      if (operation.kind !== "owned" || Object.prototype.hasOwnProperty.call(operation.event, "automation")) return operation
      const automation = eventAutomation(operation.event)
      return automation ? { ...operation, event: { ...operation.event, automation } } : operation
    })
    changes.push(...change(eventsPath, eventsOriginal, { ...document, operations }))
  }
  return changes
}

export function applyEventRotationsMigration(changes: RotationFileChange[]): void {
  // Check the whole preview before writing any file, so stale plans do not
  // partially overwrite a newer edit to a later document.
  for (const item of changes) {
    if (readFileSync(item.path, "utf8") !== item.original) throw new Error(`File changed since preview: ${item.path}`)
  }
  const backup = changes.length ? mkdtempSync(join(tmpdir(), "serenity-event-rotations-")) : undefined
  for (const item of changes) {
    if (readFileSync(item.path, "utf8") !== item.original) throw new Error(`File changed since preview: ${item.path}`)
    const temp = join(dirname(item.path), `.event-rotations-${randomUUID()}.tmp`)
    try {
      writeFileSync(join(backup!, `${basename(dirname(item.path))}-${basename(item.path)}`), item.original, { flag: "wx" })
      writeFileSync(temp, item.next, { flag: "wx" })
      try {
        renameSync(temp, item.path)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EPERM") throw error
        // Some Windows ACLs permit edits but prohibit replacing a file entry.
        if (readFileSync(item.path, "utf8") !== item.original) throw new Error(`File changed since preview: ${item.path}`)
        try {
          writeFileSync(item.path, item.next, { flag: "r+" })
          // r+ preserves permissions and the entry; trim any old trailing bytes.
          truncateSync(item.path, Buffer.byteLength(item.next))
        } catch (writeError) {
          writeFileSync(item.path, item.original)
          throw writeError
        }
      }
    } finally { rmSync(temp, { force: true }) }
  }
  if (backup) console.log(`Original documents backed up to ${backup}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    let confDir = "public/conf"
    let apply = false
    const args = process.argv.slice(2)
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "--apply") apply = true
      else if (args[i] === "--conf-dir" && args[i + 1] && !args[i + 1].startsWith("--")) confDir = args[++i]
      else throw new Error("Usage: migrate:event-rotations [--conf-dir <path>] [--apply]")
    }
    const changes = planEventRotationsMigration(resolve(confDir))
    if (apply) applyEventRotationsMigration(changes)
    for (const item of changes) console.log(`${apply ? "Updated" : "Would update"} ${item.path}`)
    console.log(`${changes.length} changed file(s).${apply ? "" : " Dry run. Use --apply to write."}`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
