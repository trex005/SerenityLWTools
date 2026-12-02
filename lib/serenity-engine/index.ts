import { ENGINE_VERSION } from "./core"
import { generateDailyReminders, generateDailyRemindersFromLayers } from "./reports/reminders"
import { generateAgenda, generateAgendaFromLayers } from "./reports/agenda"
import { composeConfiguration, composeEventsForDate, composeOccurrencesForDate, shinysForDate } from "./composition"
import { calculateShinysSnapshot } from "./shinys"
import { normalizeEventOperations, validateNormalizedEventOperations } from "./event-operations"
import { SerenityEngineError } from "./errors"
import { nextScheduleOccurrence } from "./schedule"

type EngineRequest = {
  operation: "daily-reminders"
  input: Parameters<typeof generateDailyReminders>[0]
} | {
  operation: "agenda"
  input: Parameters<typeof generateAgenda>[0]
} | {
  operation: "compose"
  input: { layers: Parameters<typeof composeConfiguration>[0] }
} | {
  operation: "schedule-next"
  input: {
    schedule: Parameters<typeof nextScheduleOccurrence>[0]
    nowMs: number
    includeActiveWindow?: boolean
  }
} | {
  operation: "compose-events-for-date"
  input: Parameters<typeof composeEventsForDate>[0]
} | {
  operation: "agenda-from-layers"
  input: Parameters<typeof generateAgendaFromLayers>[0]
} | {
  operation: "daily-reminders-from-layers"
  input: Parameters<typeof generateDailyRemindersFromLayers>[0]
} | {
  operation: "normalize-event-operations"
  input: { document: unknown }
} | {
  operation: "shinys-for-date"
  input: Parameters<typeof shinysForDate>[0]
} | {
  operation: "calculate-shinys-snapshot"
  input: {
    serverId: number
    groups: Parameters<typeof calculateShinysSnapshot>[1]
    servers: Parameters<typeof calculateShinysSnapshot>[2]
  }
}

export {
  calculateShinysSnapshot,
  composeConfiguration,
  composeEventsForDate,
  composeOccurrencesForDate,
  shinysForDate,
  ENGINE_VERSION,
  generateAgenda,
  generateAgendaFromLayers,
  generateDailyReminders,
  generateDailyRemindersFromLayers,
  nextScheduleOccurrence,
  normalizeEventOperations,
  validateNormalizedEventOperations,
}
export type { ConfigurationLayer, DateComposition } from "./composition"
export type { EventOperation, EventOperationsDocument, NormalizedEventOperations } from "./event-operations"
export { SerenityEngineError } from "./errors"
export type { SerenityEngineErrorCode } from "./errors"

function dispatch(request: EngineRequest) {
  switch (request.operation) {
    case "daily-reminders": return generateDailyReminders(request.input)
    case "agenda": return generateAgenda(request.input)
    case "compose": return composeConfiguration(request.input.layers)
    case "compose-events-for-date": return composeEventsForDate(request.input)
    case "agenda-from-layers": return generateAgendaFromLayers(request.input)
    case "daily-reminders-from-layers": return generateDailyRemindersFromLayers(request.input)
    case "normalize-event-operations": return normalizeEventOperations(request.input.document)
    case "schedule-next":
      return nextScheduleOccurrence(request.input.schedule, request.input.nowMs, request.input.includeActiveWindow)
    case "shinys-for-date": return shinysForDate(request.input)
    case "calculate-shinys-snapshot":
      return calculateShinysSnapshot(request.input.serverId, request.input.groups, request.input.servers)
    default: throw new Error(`Unsupported Serenity engine operation ${JSON.stringify((request as EngineRequest).operation)}`)
  }
}

export const invoke = (requestJson: string): string => {
  try {
    const request = JSON.parse(requestJson) as EngineRequest
    if (!request?.input) {
      throw new Error(`Unsupported Serenity engine operation ${JSON.stringify(request?.operation)}`)
    }
    const result = dispatch(request)
    return JSON.stringify({
      ok: true,
      engineVersion: ENGINE_VERSION,
      result,
    })
  } catch (error) {
    return JSON.stringify({
      ok: false,
      engineVersion: ENGINE_VERSION,
      errorCode: error instanceof SerenityEngineError ? error.code : "INVALID_REQUEST",
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

export { hotDealsForWeek, resolveEventRotations, materializeRotatingEvent, validateEventRotations } from "./event-rotations"
export type { EventRotations, HotDealsRotation, AlternatingRotation, EventAutomation } from "./event-rotations"
