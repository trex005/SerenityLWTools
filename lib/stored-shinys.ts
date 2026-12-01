import { getActiveTag } from "./config-tag"
import { hasAdminAccessForTag, isAdminModeEnabledForTag, readScopedStateForTag } from "./scoped-storage"
import { applyShinysDraft, type ShinysDraft } from "./shinys-draft"

export const readStoredShinysDraft = (tag: string) => {
  const active = getActiveTag()
  const allowed = isAdminModeEnabledForTag(active) && (active === tag || hasAdminAccessForTag(tag))
  return allowed ? readScopedStateForTag<ShinysDraft>(tag, "shinys") : null
}

export const applyStoredShinysDraft = (tag: string, config: Record<string, any>) =>
  applyShinysDraft(config, readStoredShinysDraft(tag))
