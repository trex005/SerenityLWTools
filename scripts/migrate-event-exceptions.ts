import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { normalizeLegacyEvent } from "../lib/serenity-engine/legacy-event-exceptions"
import { normalizeEventOperations } from "../lib/serenity-engine/event-operations"
import { applyEventRotationsMigration } from "./migrate-event-rotations"

export type ExceptionFileChange = { path: string; original: string; next: string }

/** Keep operations and their ownership intact; only owned templates can be converted. */
export function migrateEventExceptionsDocument(document: any): any {
  if (document?.schemaVersion === 2) {
    normalizeEventOperations(document)
    return { ...document, operations: document.operations.map((operation: any) => operation.kind === "owned"
      ? { ...operation, event: normalizeLegacyEvent(operation.event) } : operation) }
  }
  if (Array.isArray(document)) return document.map(normalizeLegacyEvent)
  if (Array.isArray(document?.events)) return { ...document, events: document.events.map(normalizeLegacyEvent) }
  throw new Error("Expected version 2 event operations or a legacy events array")
}

export function planEventExceptionsMigration(confDir: string): ExceptionFileChange[] {
  const changes: ExceptionFileChange[] = []
  // Exactly one level: historical archive trees must never be rewritten.
  for (const entry of readdirSync(confDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || /^archive(?:-|$)/i.test(entry.name)) continue
    const path = join(confDir, entry.name, "events.json")
    if (!existsSync(path)) continue
    const original = readFileSync(path, "utf8")
    const document = JSON.parse(original.replace(/^\uFEFF/, ""))
    const migrated = migrateEventExceptionsDocument(document)
    if (JSON.stringify(document) === JSON.stringify(migrated)) continue
    const newline = original.includes("\r\n") ? "\r\n" : "\n"
    changes.push({ path, original, next: JSON.stringify(migrated, null, 2).replace(/\n/g, newline) + newline })
  }
  return changes
}

// Share the existing stale-preview checks, original-file backups and Windows-safe writes.
export const applyEventExceptionsMigration = applyEventRotationsMigration

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    let confDir = "public/conf"
    let apply = false
    const args = process.argv.slice(2)
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "--apply") apply = true
      else if (args[i] === "--conf-dir" && args[i + 1] && !args[i + 1].startsWith("--")) confDir = args[++i]
      else throw new Error("Usage: migrate:event-exceptions [--conf-dir <path>] [--apply]")
    }
    const changes = planEventExceptionsMigration(resolve(confDir))
    if (apply) applyEventExceptionsMigration(changes)
    for (const change of changes) console.log(`${apply ? "Updated" : "Would update"} ${change.path}`)
    console.log(`${changes.length} changed file(s).${apply ? "" : " Dry run. Use --apply to write."}`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
