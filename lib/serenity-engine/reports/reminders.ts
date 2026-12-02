import { addDateKeyDays, type TagConfig } from "../core"
import { composeOccurrencesForDate, occurrencesForDate, type ConfigurationLayer } from "../composition"

const BULLET_PREFIX = "\u2022 "

type ReminderLine = {
  event: any
  line: string
  title: string
  startTime: string
  hasTimedStart: boolean
}

const reminderLine = (event: any, titleField: "tomorrowTitle" | "endOfDayTitle"): ReminderLine => {
  const channelTitle = event[titleField]
  const rawTitle = typeof channelTitle === "string" && channelTitle.trim() ? channelTitle : event.title ?? "Untitled event"
  const title = typeof rawTitle === "string" ? rawTitle.trim() || "Untitled event" : "Untitled event"
  const rawStart = event.startTime
  const startTime = typeof rawStart === "string" ? rawStart.trim() : ""
  const rawAllDay = event.isAllDay
  const isAllDay = typeof rawAllDay === "boolean" ? rawAllDay : false
  const hasTimedStart = Boolean(startTime) && !isAllDay
  return {
    event,
    line: `${hasTimedStart ? `${startTime} - ` : BULLET_PREFIX}${title}`,
    title,
    startTime,
    hasTimedStart,
  }
}

const compareLines = (a: ReminderLine, b: ReminderLine): number => {
  if (a.hasTimedStart !== b.hasTimedStart) return a.hasTimedStart ? -1 : 1
  if (a.hasTimedStart) {
    const time = a.startTime.localeCompare(b.startTime)
    if (time) return time
  } else {
    const order = (Number.isFinite(a.event?.order_value) ? a.event.order_value : 0)
      - (Number.isFinite(b.event?.order_value) ? b.event.order_value : 0)
    if (order) return order
  }
  const title = a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
  return title || String(a.event?.id ?? "").localeCompare(String(b.event?.id ?? ""))
}

const duration = (totalMinutes: number): string => {
  if (totalMinutes <= 0) return "0 minutes"
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  const parts: string[] = []
  if (hours) parts.push(`${hours} hour${hours === 1 ? "" : "s"}`)
  if (minutes) parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`)
  return parts.join(" ")
}

export type DailyReminderReport = {
  content: string
  dayReminders: string[]
  tomorrowReminders: string[]
  todayEventCount: number
  tomorrowEventCount: number
}

const reminderReport = (todayEvents: any[], tomorrowEvents: any[], minutesUntilReset: number): DailyReminderReport => {
  const select = (items: any[], property: string, titleField: "tomorrowTitle" | "endOfDayTitle") => items.filter(event => Boolean(event[property]))
    .map(event => reminderLine(event, titleField))
    .sort(compareLines)
    .map(({ line }) => line)
  const dayReminders = select(todayEvents, "remindEndOfDay", "endOfDayTitle")
  const tomorrowReminders = select(tomorrowEvents, "remindTomorrow", "tomorrowTitle")
  const sections = [`Reset in ${duration(minutesUntilReset)}!`]
  if (tomorrowReminders.length) sections.push(`Tomorrow:\n${tomorrowReminders.join("\n")}`)
  if (dayReminders.length) sections.push(`Reminders:\n${dayReminders.join("\n")}`)
  return {
    content: sections.join("\n\n"),
    dayReminders,
    tomorrowReminders,
    todayEventCount: todayEvents.length,
    tomorrowEventCount: tomorrowEvents.length,
  }
}

export const generateDailyReminders = ({
  events,
  tagConfig,
  reportDate,
  minutesUntilReset,
}: {
  events: any[]
  tagConfig: TagConfig
  reportDate: string
  minutesUntilReset: number
}): DailyReminderReport => {
  const resolve = (date: string) => occurrencesForDate(events, date, tagConfig).map(({ event }) => event)
  return reminderReport(resolve(reportDate), resolve(addDateKeyDays(reportDate, 1)), minutesUntilReset)
}

export const generateDailyRemindersFromLayers = ({
  layers,
  localTag,
  reportDate,
  minutesUntilReset,
}: {
  layers: ConfigurationLayer[]
  localTag?: string
  reportDate: string
  minutesUntilReset: number
}): DailyReminderReport => {
  const resolve = (date: string) => composeOccurrencesForDate({ layers, localTag, date }).map(({ event }) => event)
  return reminderReport(resolve(reportDate), resolve(addDateKeyDays(reportDate, 1)), minutesUntilReset)
}
