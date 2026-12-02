import { addDateKeyDays, dateKeyToDay, resolveRecurrenceDateKey, weekdayForDateKey, type TagConfig } from "./core"
import type { JsonObject } from "./event-operations"
import tables from "./hot-deals-data.json"

export type HotDealsRotation = { mode: "season" | "offseason"; startTag: string; startOffset: number; week: number; season?: number }
export type AlternatingRotation = { startTag: string; startOffset: number; first: "zombie" | "trial" }
export type EventRotations = { hotDeals?: HotDealsRotation | null; alternating?: AlternatingRotation | null }
export type EventAutomation = { type: "hot-deal" | "alternating"; event: string; variant?: "event" | "first-day" | "final-day" | "before-final-day" }

const legacy = new Map<string, EventAutomation>([
  ["ev-1739556688004", { type: "alternating", event: "zombie" }],
  ["ev-1739556987954", { type: "alternating", event: "trial" }],
  ["ev-1739556818565", { type: "alternating", event: "doomsday" }],
  ["ev-1740278810425", { type: "alternating", event: "rampage" }],
  ["151805d5-5c6a-4cc0-a62b-9ab90c54d5a0", { type: "alternating", event: "zombie-stamina" }],
  ["bbfaaf83-8941-4591-a7a8-40d344b44b3b", { type: "alternating", event: "trial-stamina" }],
  ["41b7230f-eac7-478d-8f95-2955050d1da0", { type: "hot-deal", event: "bullseye" }],
  ["fe4d455d-6f36-45b2-92c2-24c32521473f", { type: "hot-deal", event: "glitteringMarket", variant: "before-final-day" }],
  ["226d3b1b-ce75-444f-ac11-5ee3fe3af4b4", { type: "hot-deal", event: "bountyHunter" }],
  ["a977dd2f-9247-4c5b-bab1-5956e0a8e974", { type: "hot-deal", event: "glitteringMarket", variant: "final-day" }],
  ["6e7e34c6-751b-4ab6-8835-07550612f5a9", { type: "hot-deal", event: "glitteringMarket", variant: "first-day" }],
  ["92893585-69e4-4b01-bb25-2f4ede6ae5b5", { type: "hot-deal", event: "bountyHunter", variant: "final-day" }],
])

export function eventAutomation(event: JsonObject): EventAutomation | undefined {
  if (event.automation === null) return undefined
  const value = event.automation ?? legacy.get(String(event.id))
  if (!value || typeof value !== "object") return undefined
  const automation = value as EventAutomation
  return automation.type === "hot-deal" || automation.type === "alternating" ? automation : undefined
}

export function validateEventRotations(value: EventRotations, config: TagConfig): void {
  for (const [name, settings] of Object.entries(value)) {
    if (name !== "hotDeals" && name !== "alternating") throw new Error(`Unknown rotation ${name}`)
    if (settings === null || settings === undefined) continue
    if (!settings || typeof settings !== "object" || !Number.isSafeInteger(settings.startOffset)) throw new Error(`Invalid ${name} reference`)
    const reference = resolveRecurrenceDateKey(settings.startTag, settings.startOffset, config)
    if (weekdayForDateKey(reference) !== "monday") throw new Error(`${name} reference must be a Monday in server time`)
    if (name === "hotDeals") {
      const hot = settings as HotDealsRotation
      if (!(hot.mode === "season" || hot.mode === "offseason") || !Number.isInteger(hot.week) || hot.week < 1 || hot.week > (hot.mode === "season" ? 8 : 4)) throw new Error("Choose a valid Hot Deals mode and reference week")
      if (hot.season !== undefined && (!Number.isSafeInteger(hot.season) || hot.season < 1)) throw new Error("Season must be a positive integer")
    } else if ((settings as AlternatingRotation).first !== "zombie" && (settings as AlternatingRotation).first !== "trial") throw new Error("Choose the reference week's alternating event")
  }
}

export function resolveEventRotations(
  layers: readonly { tag: string; config?: Record<string, any> | null }[],
  config: TagConfig,
  date: string,
): EventRotations {
  const day = dateKeyToDay(date)
  const result: EventRotations = {}
  for (const layer of layers) {
    const own = layer.config?.tags?.[layer.tag]
    const contextual = config.tags?.[layer.tag]
    const start = contextual?.startDate ?? own?.startDate
    const end = contextual && Object.prototype.hasOwnProperty.call(contextual, "endDate") ? contextual.endDate : own?.endDate
    if (!start || day < dateKeyToDay(start) || (end && day > dateKeyToDay(end))) continue
    const rotations = layer.config?.eventRotations
    if (!rotations) continue
    Object.assign(result, rotations)
  }
  validateEventRotations(result, config)
  return result
}

export function hotDealsForWeek(settings: HotDealsRotation, week: number): string[] {
  const inSeason = settings.mode === "season" && week >= 1 && week <= 8
  const postWeek = settings.mode === "season" ? week - 8 : week
  if (settings.mode === "season" && !inSeason && postWeek < 1) return []
  const table = inSeason ? tables.in_season_weekly_rotation : tables.off_season_four_week_rotation
  const index = inSeason ? week : ((postWeek - 1) % 4 + 4) % 4 + 1
  let events = [...(table as Record<string, string[]>)[String(index)]]
  if (settings.season === 2) {
    if (inSeason && (week === 2 || week === 3)) events = events.map(event => event === "bountyHunter" ? "glitteringMarket" : event === "glitteringMarket" ? "bountyHunter" : event)
    if (!inSeason && postWeek === 6) events.push("overlordBP")
    if (!inSeason && postWeek === 7) events = events.filter(event => event !== "overlordBP")
  }
  const season = settings.season ?? 3
  if (season < 2 || (season === 2 && (inSeason || 56 + (postWeek - 1) * 7 + 1 < 89))) events = events.filter(event => event !== "overlordBP")
  return events
}

const allDays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
const hotDays: Record<string, string[]> = {
  bullseye: allDays.slice(1, 6), bountyHunter: allDays.slice(1), glitteringMarket: allDays.slice(1), totalMobilisation: allDays.slice(1),
  energyLootQuest: allDays, moonstone: allDays, heroGrowthBP: allDays, overlordBP: allDays, droneBP: allDays,
}

export function materializeRotatingEvent(event: JsonObject, settings: EventRotations, date: string, localTag: string, config: TagConfig): JsonObject {
  const automation = eventAutomation(event)
  if (!automation) return event
  const rotation = automation.type === "hot-deal" ? settings.hotDeals : settings.alternating
  if (rotation === undefined) return event
  if (rotation === null) return { ...event, automation, recurrence: { type: "none" } }
  const day = dateKeyToDay(date)
  const reference = dateKeyToDay(resolveRecurrenceDateKey(rotation.startTag, rotation.startOffset, config))
  const deltaWeeks = Math.floor((day - reference) / 7)
  const monday = addDateKeyDays(resolveRecurrenceDateKey(rotation.startTag, rotation.startOffset, config), deltaWeeks * 7)
  let days: string[]
  if (automation.type === "hot-deal") {
    const hot = rotation as HotDealsRotation
    days = hotDealsForWeek(hot, hot.week + deltaWeeks).includes(automation.event) ? hotDays[automation.event] ?? [] : []
    if (days.length && automation.variant === "first-day") days = [days[0]]
    if (days.length && automation.variant === "final-day") days = [days[days.length - 1]]
    if (days.length && automation.variant === "before-final-day") days = days.slice(0, -1)
  } else {
    const first = (rotation as AlternatingRotation).first
    const zombie = ((deltaWeeks % 2 + 2) % 2 === 0) === (first === "zombie")
    const matches = zombie ? ["zombie", "rampage", "zombie-stamina"] : ["trial", "doomsday", "trial-stamina"]
    days = !matches.includes(automation.event) ? [] : automation.event.endsWith("stamina") ? ["tuesday"] : ["rampage", "doomsday"].includes(automation.event) ? ["sunday"] : ["wednesday", "thursday", "friday"]
  }
  const localStart = config.tags?.[localTag]?.startDate
  if (!localStart) throw new Error(`Missing alliance start date for ${localTag}`)
  const offset = dateKeyToDay(monday) - dateKeyToDay(localStart)
  return { ...event, automation, recurrence: {
    type: "days", startTag: localTag, startOffset: Math.max(offset, 0), endOffset: offset + 6,
    onPeriods: days.length ? 1 : 0, offPeriods: 0, daysOfWeek: days,
  } }
}
