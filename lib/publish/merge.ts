export type ResolveConflict = (path: string, published: unknown, draft: unknown) => boolean

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const object = (value: any): value is Record<string, any> => value !== null && typeof value === "object" && !Array.isArray(value)

/** Merge only local changes, preserving independently published fields. */
export function mergePublish(base: any, draft: any, remote: any, resolve: ResolveConflict, path = ""): any {
  if (equal(base, draft)) return remote
  if (equal(base, remote) || equal(draft, remote)) return draft
  if (path.endsWith("/editedAt")) return draft
  if (object(base) && object(draft) && object(remote)) {
    const result: Record<string, any> = {}
    for (const key of new Set([...Object.keys(base), ...Object.keys(draft), ...Object.keys(remote)])) {
      const value = key === "updated" ? remote[key] : mergePublish(base[key], draft[key], remote[key], resolve, `${path}/${key}`)
      if (value !== undefined) result[key] = value
    }
    return result
  }
  if ((path === "/operations" || path === "/tips") && [base, draft, remote].every(Array.isArray)) {
    const index = (items: any[]) => Object.fromEntries(items.map(item => [item.event?.id ?? item.id, item]))
    return Object.values(mergePublish(index(base), index(draft), index(remote), resolve, `${path}/items`))
  }
  return resolve(path, remote, draft) ? draft : remote
}
