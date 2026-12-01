import { dateKeyToDay } from "./core"
import type { JsonObject } from "./event-operations"

export type ShinysSnapshot = {
  group: [number, number]
  phases: number[][]
  skipped: number[]
}

export type ShinysSettings = {
  serverId?: number
  explicitlyExcludedServers: number[]
  excludedServers: number[]
  snapshot?: ShinysSnapshot
}

const numericSort = (a: number, b: number) => a - b
const isServerId = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0
const isGroup = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2
  && value.every(isServerId) && value[0] <= value[1]
const phaseOfDay = (day: number) => ((day % 3) + 3) % 3
const integerValue = (value: unknown): number =>
  typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value)) ? Number(value) : NaN

export function calculateShinysSnapshot(
  serverId: number,
  groups: readonly (readonly number[])[],
  servers: readonly { id?: unknown; timestamp?: unknown }[],
): ShinysSnapshot {
  if (!isServerId(serverId)) throw new Error("A positive integer server ID is required")
  if (!Array.isArray(groups) || !groups.every(isGroup)) throw new Error("Invalid server group: expected [first, last] integer ranges")
  if (!Array.isArray(servers)) throw new Error("Expected a server records array")
  const matches = groups.filter(([first, last]) => first <= serverId && serverId <= last)
  if (matches.length !== 1) throw new Error(`Expected exactly one server group for server ${serverId}`)
  const ordered = [...groups].sort(([first], [otherFirst]) => first - otherFirst)
  for (let index = 1; index < ordered.length; index++) {
    if (ordered[index][0] <= ordered[index - 1][1]) throw new Error("Server groups overlap")
  }
  const [first, last] = matches[0]
  if (last - first >= 10000) throw new Error("Server group exceeds 10000 members")
  const openingDays = new Map<number, number>()
  for (const record of servers) {
    if (!record) continue
    const id = integerValue(record.id)
    if (!isServerId(id) || id < first || id > last) continue
    const opening = integerValue(record.timestamp)
    if (!Number.isSafeInteger(opening) || opening <= 0 || !Number.isFinite(new Date(opening).getTime())) continue
    openingDays.set(id, Math.floor((opening - 7200000) / 86400000))
  }
  const phases: number[][] = [[], [], []]
  const skipped: number[] = []
  for (let id = first; id <= last; id++) {
    const day = openingDays.get(id)
    if (day === undefined) skipped.push(id)
    else phases[phaseOfDay(day)].push(id)
  }
  return { group: [first, last], phases, skipped }
}

const isSnapshot = (value: any): value is ShinysSnapshot => {
  if (!isGroup(value?.group) || !Array.isArray(value.phases) || value.phases.length !== 3) return false
  const [first, last] = value.group
  const seen = new Set<number>()
  for (const ids of [...value.phases, value.skipped]) {
    if (!Array.isArray(ids)) return false
    for (const id of ids) {
      if (!isServerId(id) || id < first || id > last || seen.has(id)) return false
      seen.add(id)
    }
  }
  return seen.size === last - first + 1
}

export function resolveShinysSettings(layers: readonly { config?: Record<string, any> | null }[]): ShinysSettings {
  let serverId: number | undefined
  const explicit = new Set<number>()
  const snapshots: ShinysSnapshot[] = []
  for (const layer of layers) {
    const settings = layer.config?.shinys
    if (!settings) continue
    if (isServerId(settings.serverId)) serverId = settings.serverId
    if (Array.isArray(settings.excludedServers)) {
      for (const id of settings.excludedServers) if (isServerId(id)) explicit.add(id)
    }
    if (isSnapshot(settings.snapshot)) snapshots.push(settings.snapshot)
  }
  const explicitlyExcludedServers = [...explicit].sort(numericSort)
  if (serverId !== undefined) explicit.add(serverId)
  const snapshot = snapshots.reverse().find(({ group }) => serverId !== undefined && group[0] <= serverId && serverId <= group[1])
  return { serverId, snapshot, explicitlyExcludedServers, excludedServers: [...explicit].sort(numericSort) }
}

export function formatShinysTitle(ids: readonly number[]): string {
  const sorted = [...new Set(ids)].sort(numericSort)
  if (!sorted.length) return "No SHINYs in this group today"
  const ranges: string[] = []
  for (let index = 0; index < sorted.length; index++) {
    const first = sorted[index]
    while (sorted[index + 1] === sorted[index] + 1) index++
    const last = sorted[index]
    ranges.push(first === last ? String(first) : `${first}-${last}`)
  }
  return `SHINYs in ${ranges.join(", ")}`
}

export const shinysPhaseServers = (settings: ShinysSettings, phase: number): number[] =>
  settings.snapshot?.phases[phase]?.filter(id => !settings.excludedServers.includes(id)) ?? []

export const getShinysServersForDate = (settings: ShinysSettings, date: string): number[] =>
  shinysPhaseServers(settings, phaseOfDay(dateKeyToDay(date)))

export function materializeShinysEvent(
  event: JsonObject,
  phase: number,
  localTag: string,
  localStartDate: string,
  settings: ShinysSettings,
): JsonObject {
  return {
    ...event,
    shinysPhase: phase,
    title: formatShinysTitle(shinysPhaseServers(settings, phase)),
    recurrence: {
      type: "days",
      startTag: localTag,
      startOffset: phaseOfDay(phase - dateKeyToDay(localStartDate)),
      onPeriods: 1,
      offPeriods: 2,
      daysOfWeek: ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
    },
  }
}
