import { calculateShinysSnapshot, resolveShinysSettings, type ShinysSnapshot } from "./serenity-engine/shinys"
import { deepEqual } from "./config-merge"
import { buildDateScopedConfigUrl } from "./config-url"

type Settings = { serverId?: number; excludedServers?: number[]; snapshot?: ShinysSnapshot }
export type ShinysDraft = { [K in keyof Settings]?: Settings[K] | null }

export function applyShinysDraft(config: Record<string, any>, draft: ShinysDraft | null) {
  if (!draft) return config
  const shinys = { ...config.shinys }
  for (const [key, value] of Object.entries(draft)) {
    if (value === null) delete shinys[key]
    else shinys[key] = value
  }
  const next = { ...config }
  if (Object.keys(shinys).length) next.shinys = shinys
  else delete next.shinys
  return next
}

function parseServer(text: string) {
  const id = Number(text)
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(id) || id < 1) {
    throw new Error(`Enter a positive whole server number in place of "${text}".`)
  }
  return id
}

export function parseExcludedServers(text: string): number[] {
  const ids = new Set<number>()
  for (const token of text.trim().replace(/\s*-\s*/g, "-").split(/[\s,]+/).filter(Boolean)) {
    const parts = token.split("-")
    const first = parseServer(parts[0])
    const last = parts.length === 1 ? first : parseServer(parts[1])
    if (parts.length > 2 || last < first || last - first >= 10000) throw new Error(`Invalid server range "${token}".`)
    for (let id = first; id <= last; id++) ids.add(id)
  }
  return [...ids].sort((a, b) => a - b)
}

export async function refreshShinysDraft(
  published: Record<string, any>,
  parents: { config?: Record<string, any> | null }[],
  home: string,
  exclusions: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
  publishedParents = parents,
): Promise<ShinysDraft> {
  const inherited = resolveShinysSettings(parents)
  const ownHome = home.trim() ? parseServer(home.trim()) : undefined
  const serverId = ownHome ?? inherited.serverId
  if (!serverId) throw new Error("Enter a home server to look up its group.")
  const excluded = parseExcludedServers(exclusions)
  const [groups, servers] = await Promise.all(["server_groups.json", "servers.json"].map(async (file) => {
    const response = await fetchImpl(buildDateScopedConfigUrl(file), { cache: "no-store", signal })
    if (!response.ok) throw new Error(`Could not refresh ${file} (HTTP ${response.status}).`)
    const value = await response.json()
    if (!Array.isArray(value)) throw new Error(`Expected a JSON array in ${file}.`)
    return value
  }))
  const snapshot = calculateShinysSnapshot(serverId, groups, servers)
  if (!snapshot.phases.some((ids) => ids.length)) throw new Error("No servers in this group have usable start dates.")
  const candidateParent = resolveShinysSettings([...publishedParents, { config: { shinys: { serverId } } }])
  const settings: Settings = {
    serverId: ownHome,
    excludedServers: excluded.length ? excluded : undefined,
    snapshot: deepEqual(candidateParent.snapshot, snapshot) ? undefined : snapshot,
  }
  const draft: ShinysDraft = {}
  for (const key of ["serverId", "excludedServers", "snapshot"] as const) {
    if (!deepEqual(settings[key], published.shinys?.[key])) {
      Object.assign(draft, { [key]: settings[key] ?? null })
    }
  }
  return draft
}
