"use client"

import { Card, CardContent } from "@/components/ui/card"
import { useConfigData } from "@/hooks/use-config-data"
import { useDateOccurrences } from "@/hooks/use-date-events"
import { formatEventTimeLocally, formatInAppTimezone } from "@/lib/date-utils"
import { compareEventsByOrderValue } from "@/lib/event-order"

interface ReadOnlyDayAgendaProps {
  day: string
  date: Date
  showLocalTime?: boolean
}

export function ReadOnlyDayAgenda({ date, showLocalTime = false }: ReadOnlyDayAgendaProps) {
  // Access events data from config
  const { isLoaded } = useConfigData()
  const dateKey = formatInAppTimezone(date, "yyyy-MM-dd")
  const occurrences = useDateOccurrences(dateKey)
  const events = isLoaded ? occurrences.map(({ event }) => event).filter(event => event.includeOnWebsite !== false) : []
  const allDayEvents = events.filter(event => event.isAllDay).sort(compareEventsByOrderValue)
  const timeEvents = events.filter(event => !event.isAllDay)
    .sort((a, b) => (a.startTime || "00:00").localeCompare(b.startTime || "00:00"))

  return (
    <div className="space-y-5">
      {/* Time-specific Events Section - Now displayed first */}
      {timeEvents.length > 0 && (
        <div>
          <h4 className="section-label mb-1.5">Scheduled</h4>
          <div className="space-y-1.5">
            {timeEvents.map((event) => (
              <ReadOnlyEventCard
                key={JSON.stringify([event.id, event.occurrenceSourceDate])}
                event={event}
                date={date}
                showLocalTime={showLocalTime}
              />
            ))}
          </div>
        </div>
      )}

      {/* All-day Events Section - Now displayed second */}
      {allDayEvents.length > 0 && (
        <div>
          <h4 className="section-label mb-1.5">All-day</h4>
          <div className="space-y-1.5">
            {allDayEvents.map((event) => (
              <ReadOnlyEventCard
                key={JSON.stringify([event.id, event.occurrenceSourceDate])}
                event={event}
                date={date}
                showLocalTime={showLocalTime}
              />
            ))}
          </div>
        </div>
      )}

      {/* Empty state message */}
      {allDayEvents.length === 0 && timeEvents.length === 0 && (
        <div className="text-center py-6 text-muted-foreground">No events scheduled for this day.</div>
      )}
    </div>
  )
}

interface ReadOnlyEventCardProps {
  event: any
  date: Date
  showLocalTime?: boolean
}

function ReadOnlyEventCard({
  event,
  date,
  showLocalTime = false,
}: ReadOnlyEventCardProps) {
  const { isAllDay, startTime, endTime, description } = event

  return (
    <Card className="overflow-hidden">
      <CardContent className="flex items-start gap-x-3 p-2.5">
        {!isAllDay && startTime ? (
          <div className="w-[5.25rem] shrink-0 space-y-1 sm:w-28">
            <div className="text-[13px] font-semibold leading-tight tabular-nums">
              <span className="block text-xs font-medium text-muted-foreground">Server time</span>
              {startTime}
              {endTime ? `\u2013${endTime}` : ""}
            </div>
            {showLocalTime && (
              <div className="text-xs leading-tight tabular-nums">
                <span className="block font-medium text-muted-foreground">Local time</span>
                {formatEventTimeLocally(date, startTime)}
                {endTime ? ` – ${formatEventTimeLocally(date, endTime)}` : ""}
              </div>
            )}
          </div>
        ) : null}

        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-semibold leading-snug">{event.title}</h4>
          {description && (
            <p className="mt-0.5 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
              {description}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
