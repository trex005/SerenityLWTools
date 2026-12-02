import { getActiveTag } from "./config-tag"
import { hasAdminAccessForTag, isAdminModeEnabledForTag, readScopedStateForTag } from "./scoped-storage"
import { applyEventRotationsDraft, type EventRotationsDraft } from "./event-rotations-draft"

export const readStoredEventRotationsDraft = (tag: string) => {
  const active = getActiveTag()
  const allowed = isAdminModeEnabledForTag(active) && (active === tag || hasAdminAccessForTag(tag))
  return allowed ? readScopedStateForTag<EventRotationsDraft>(tag, "eventRotations") : null
}

export const applyStoredEventRotationsDraft = (tag: string, config: Record<string, any>) =>
  applyEventRotationsDraft(config, readStoredEventRotationsDraft(tag))
