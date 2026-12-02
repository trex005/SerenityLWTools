import { mediaPaths, readDraftMedia } from "@/lib/tip-media"
import { putMediaObject, requireMediaObject } from "./s3"
import { useEvents, acknowledgePublishedEvents } from "@/hooks/use-events"
import { useTips } from "@/hooks/use-tips"
import { createEmptyStoredEventOperations, mergePublishedAndStoredEventOperations } from "@/lib/local-event-operations"
import { normalizeEventOperations } from "@/lib/serenity-engine/event-operations"
import { mergePublish, type ResolveConflict } from "./merge"
import { buildChildDeltaFiles } from "@/lib/config-fetcher"
import { acknowledgeShinysDraft } from "@/lib/scoped-storage"
import { readStoredShinysDraft } from "@/lib/stored-shinys"
import { readStoredEventRotationsDraft } from "@/lib/stored-event-rotations"
import { acknowledgeEventRotationsDraft } from "@/lib/scoped-storage"
import { canonicalJson } from "./canonical"
import { archiveKeyFor, copyObject, fetchRemoteSnapshot, joinKey, putJsonObject, publishStamp, type S3Target } from "./s3"

export interface DeltaBundle {
  config: Record<string, unknown>
  events: { schemaVersion: number; updated: string; operations: unknown[] }
  tips: { updated: string; tips: unknown[] }
}

export type FileChangeStatus = "uploaded" | "unchanged" | "error" | "created"

export interface PublishFileResult {
  path: string
  key: string
  status: FileChangeStatus
  archiveKey?: string
  message?: string
}

export interface PublishSummary {
  stamp: string
  results: PublishFileResult[]
  uploaded: number
  unchanged: number
  failed: number
}

export async function planPublish(
  target: Omit<S3Target, "accessKeyId" | "secretAccessKey">,
  tag: string,
  effectiveTips: unknown[],
) {
  const shinysDraft = readStoredShinysDraft(tag)
  const eventRotationsDraft = readStoredEventRotationsDraft(tag)
  const deltas = (await buildChildDeltaFiles([], effectiveTips, tag, shinysDraft, false, eventRotationsDraft)) as unknown as DeltaBundle
  return {
    shinysDraft,
    eventRotationsDraft,
    files: [
      { path: `conf/${tag}/conf.json`, value: deltas.config },
      { path: `conf/${tag}/events.json`, value: deltas.events },
      { path: `conf/${tag}/tips.json`, value: deltas.tips },
    ],
  }
}

/**
 * Publish the current tag's delta files:
 * - fetch each remote file and compare canonical JSON (`updated` timestamps ignored)
 * - unchanged files are skipped entirely
 * - changed files are first archived under archive/<path>/<name>.<ISO>.json then overwritten
 * - archival happens before any overwrite so old data is never lost
 */
export async function publishTagChanges(
  target: S3Target,
  tag: string,
  effectiveTips: unknown[],
  onFileDone?: (result: PublishFileResult) => void,
  resolveConflict: ResolveConflict = (path) => { throw new Error(`Publish conflict at ${path}. Review the draft before publishing.`) },
): Promise<PublishSummary> {
  const stamp = publishStamp()
  const eventState = useEvents.getState()
  const tipState = useTips.getState()
  if (eventState.activeTag !== tag || tipState.activeTag !== tag) throw new Error("Load the target tag before publishing")
  const eventSnapshot = JSON.stringify(eventState.eventOperations)
  const tipSnapshot = JSON.stringify([tipState.overridesById, tipState.deletedTipIds])
  const { files, shinysDraft, eventRotationsDraft } = await planPublish(target, tag, effectiveTips)
  const baseline = await buildChildDeltaFiles([], tipState.publishBaseTips ?? tipState.baseTips, tag, null, true)
  const serializeOperations = (operations: ReturnType<typeof normalizeEventOperations>): any[] => [
    ...Object.values(operations.ownedEventsById).map(event => ({ kind: "owned", event })),
    ...Object.entries(operations.inheritedOverridesById).map(([id, operation]) => ({
      kind: "override", id, set: operation.setByPointer,
      ...(operation.removePointers.length ? { remove: operation.removePointers } : {}),
    })),
    ...operations.inheritedDeletedIds.map(id => ({ kind: "delete", id })),
  ]
  const eventBase = eventState.publishBase ?? eventState.layers[eventState.layers.length - 1]?.eventOperations
  if (eventBase) {
    baseline.events.operations = serializeOperations(eventBase)
    if (!shinysDraft) files[1].value = { ...baseline.events,
      operations: serializeOperations(mergePublishedAndStoredEventOperations(eventBase, eventState.eventOperations)) }
  }
  const bases = [baseline.config, baseline.events, baseline.tips]
  const acknowledge = (index: number, value: any) => {
    if (index === 1 && useEvents.getState().activeTag === tag) {
      acknowledgePublishedEvents(tag, value, eventSnapshot)
    }
    if (index === 2 && useTips.getState().activeTag === tag && JSON.stringify([useTips.getState().overridesById, useTips.getState().deletedTipIds]) === tipSnapshot) {
      useTips.setState({ overridesById: {}, deletedTipIds: [], publishBaseTips: null, initialized: false })
      void useTips.getState().initializeFromConfig(true)
    }
  }

  const results: PublishFileResult[] = []

  for (const [index, file] of files.entries()) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const key = joinKey(target, file.path)
      try {
        const { value: remote, etag } = await fetchRemoteSnapshot(target, key)
        const value = mergePublish(bases[index], file.value, remote ?? bases[index], resolveConflict)
        if ((index === 1 && !shinysDraft && eventSnapshot === JSON.stringify(createEmptyStoredEventOperations()))
          || (index === 2 && !Object.keys(tipState.overridesById).length && !tipState.deletedTipIds.length)) {
          const result: PublishFileResult = { path: file.path, key, status: "unchanged" }
          results.push(result)
          onFileDone?.(result)
          break
        }
        if (remote !== null && canonicalJson(remote) === canonicalJson(value)) {
          const result: PublishFileResult = { path: file.path, key, status: "unchanged" }
          results.push(result)
          onFileDone?.(result)
          acknowledge(index, value)
          break
        }

        if (index === 2) {
          for (const path of mediaPaths(value)) {
            const blob = await readDraftMedia(path)
            if (blob) await putMediaObject(target, joinKey(target, path.slice(1)), blob)
            else await requireMediaObject(target, joinKey(target, path.slice(1)))
          }
        }

        let archiveKey: string | undefined
        if (remote !== null) {
          archiveKey = archiveKeyFor(key, `${stamp}-${attempt}-${crypto.randomUUID()}`)
          await copyObject(target, key, archiveKey, etag)
        }

        await putJsonObject(target, key, value, etag)
        acknowledge(index, value)
        const result: PublishFileResult = {
          path: file.path,
          key,
          status: remote === null ? "created" : "uploaded",
          archiveKey,
        }
        results.push(result)
        onFileDone?.(result)
        break
      } catch (error) {
        const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
        if ((status === 409 || status === 412) && attempt < 2) continue
        const result: PublishFileResult = {
          path: file.path,
          key,
          status: "error",
          message: error instanceof Error ? error.message : String(error),
        }
        results.push(result)
        onFileDone?.(result)
        break
      }
    }
  }

  const rotationPublished = ["conf.json", "events.json"].every(name =>
    results.some(result => result.path === `conf/${tag}/${name}` && result.status !== "error"))
  if (shinysDraft && rotationPublished) acknowledgeShinysDraft(tag, shinysDraft)
  if (eventRotationsDraft && rotationPublished) acknowledgeEventRotationsDraft(tag, eventRotationsDraft)

  return {
    stamp,
    results,
    uploaded: results.filter((r) => r.status === "uploaded" || r.status === "created").length,
    unchanged: results.filter((r) => r.status === "unchanged").length,
    failed: results.filter((r) => r.status === "error").length,
  }
}
