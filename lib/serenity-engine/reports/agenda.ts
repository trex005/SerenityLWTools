import { addDateKeyDays, validateReportDateRange, type TagConfig } from "../core"
import { composeOccurrencesForDate, occurrencesForDate, type ConfigurationLayer } from "../composition"

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

const parts = (dateKey: string): { year: number; month: number; day: number; weekday: number } => {
  const [year, month, day] = dateKey.split("-").map(Number)
  return { year, month, day, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() }
}

const shortDate = (dateKey: string, withYear = false): string => {
  const value = parts(dateKey)
  return `${MONTHS[value.month - 1]} ${value.day}${withYear ? `, ${value.year}` : ""}`
}

const dayHeader = (dateKey: string): string => {
  const value = parts(dateKey)
  return `${WEEKDAYS[value.weekday]}, ${MONTHS[value.month - 1]} ${value.day}`
}

export const formatIndentedDescription = (description: string): string =>
  description ? description.split("\n").map((line) => `  ${line}`).join("\n") : ""

const hashString = (value: string): string => {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) hash = ((hash << 5) - hash + value.charCodeAt(index)) | 0
  return String(hash)
}

const orderValue = (event: any): number => Number.isFinite(event?.order_value) ? event.order_value : 0
const eventTitle = (event: any): string => typeof event?.title === "string" && event.title.trim()
  ? event.title
  : event?.id ? `[Untitled event: ${event.id}]` : "[Untitled event]"

const compareForDate = (a: any, b: any): number => {
  const aAllDay = Boolean(a.isAllDay)
  const bAllDay = Boolean(b.isAllDay)
  if (aAllDay !== bAllDay) return aAllDay ? 1 : -1
  if (!aAllDay) {
    const time = String(a.startTime || "00:00")
      .localeCompare(String(b.startTime || "00:00"))
    if (time) return time
  } else {
    const order = orderValue(a) - orderValue(b)
    if (order) return order
    const title = eventTitle(a).localeCompare(eventTitle(b), undefined, { sensitivity: "base" })
    if (title) return title
    return String(a?.id ?? "").localeCompare(String(b?.id ?? ""))
  }
  return 0
}

const generateAgendaWithResolver = ({
  resolve,
  startDate,
  endDate,
  referenceDate,
}: {
  resolve: (dateKey: string) => any[]
  startDate: string
  endDate: string
  referenceDate?: string
}): { content: string; eventCount: number } => {
  validateReportDateRange(startDate, endDate)
  let content = `Schedule for ${shortDate(startDate)} - ${shortDate(endDate, true)}\n\n`
  const includedDescriptions = new Set<string>()
  const tomorrow = referenceDate ? addDateKeyDays(referenceDate, 1) : undefined
  let eventCount = 0

  for (let dateKey = startDate; dateKey <= endDate; dateKey = addDateKeyDays(dateKey, 1)) {
    const dateEvents = resolve(dateKey).filter(event => event.includeInBriefing !== false)
      .sort(compareForDate)
    if (!dateEvents.length) continue

    let header = dayHeader(dateKey)
    if (dateKey === referenceDate) header = `Today: ${header}`
    else if (dateKey === tomorrow) header = `Tomorrow: ${header}`
    content += `${header}\n`

    for (const event of dateEvents) {
      const isAllDay = Boolean(event.isAllDay)
      const startTime = event.startTime
      const endTime = event.endTime
      const description = event.description
      let time = ""
      if (!isAllDay && startTime) time = `${startTime}${endTime ? ` - ${endTime}` : ""}: `
      content += `- ${time}${event.title}`
      if (description) {
        const key = `${event.id}-${hashString(String(description))}`
        if (!includedDescriptions.has(key)) {
          content += `\n${formatIndentedDescription(String(description))}`
          includedDescriptions.add(key)
        }
      }
      content += "\n"
      eventCount += 1
    }
    content += "\n"
  }
  return { content, eventCount }
}

export const generateAgenda = ({
  events,
  tagConfig,
  startDate,
  endDate,
  referenceDate,
}: {
  events: any[]
  tagConfig: TagConfig
  startDate: string
  endDate: string
  referenceDate?: string
}): { content: string; eventCount: number } => generateAgendaWithResolver({
  resolve: date => occurrencesForDate(events, date, tagConfig).map(({ event }) => event),
  startDate,
  endDate,
  referenceDate,
})

export const generateAgendaFromLayers = ({
  layers,
  localTag,
  startDate,
  endDate,
  referenceDate,
}: {
  layers: ConfigurationLayer[]
  localTag?: string
  startDate: string
  endDate: string
  referenceDate?: string
}): { content: string; eventCount: number } => generateAgendaWithResolver({
  resolve: (date) => composeOccurrencesForDate({ layers, localTag, date }).map(({ event }) => event),
  startDate,
  endDate,
  referenceDate,
})
