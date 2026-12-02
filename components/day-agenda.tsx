/**
 * Day Agenda Component
 *
 * This component displays and manages events for a specific day.
 */
"use client"

import { type ReactNode } from "react"
import { EventCard } from "@/components/event-card"
import { useEvents } from "@/hooks/use-events"
import { useDateOccurrences } from "@/hooks/use-date-events"
import { useOverrideDiff } from "@/hooks/use-override-diff"
import { formatInAppTimezone } from "@/lib/date-utils"
import { compareEventsByOrderValue, getEventOrderValue, getEventTitleForSort } from "@/lib/event-order"
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable"
import { restrictToVerticalAxis } from "@dnd-kit/modifiers"
import { CSS } from "@dnd-kit/utilities"
import { GripVertical } from "lucide-react"

interface DayAgendaProps {
  day: string
  date: Date
  showLocalTime?: boolean
}

/**
 * DayAgenda component displays events for a specific day of the week
 * It separates all-day events from time-specific events.
 */
export function DayAgenda({ date, showLocalTime = false }: DayAgendaProps) {
  const { updateEventOrderValue } = useEvents()
  const dateKey = formatInAppTimezone(date, "yyyy-MM-dd")
  const occurrences = useDateOccurrences(dateKey, true)
  const { diffIndex } = useOverrideDiff()
  const eventOverrideIndex = diffIndex?.events ?? {}
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  )

  const timed = occurrences.filter(({ event }) => !event.isAllDay)
    .sort((a, b) => (a.event.startTime || "00:00").localeCompare(b.event.startTime || "00:00"))
  const allDay = occurrences.filter(({ event }) => event.isAllDay)
    .sort((a, b) => compareEventsByOrderValue(a.event, b.event))
  const keyFor = (event: any) => JSON.stringify([event.id, event.occurrenceSourceDate])

  const handleAllDayDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    const oldIndex = allDay.findIndex(({ event }) => keyFor(event) === active.id)
    const newIndex = allDay.findIndex(({ event }) => keyFor(event) === over.id)
    if (oldIndex < 0 || newIndex < 0) return
    const reordered = [...allDay]
    const [moved] = reordered.splice(oldIndex, 1)
    reordered.splice(newIndex, 0, moved)
    // Order belongs to the series, including all its occurrences on this date.
    const previous = reordered.slice(0, newIndex).reverse().find(item => item.event.id !== moved.event.id)
    const next = reordered.slice(newIndex + 1).find(item => item.event.id !== moved.event.id)
    if (!previous && !next) return
    const value = previous && next ? (getEventOrderValue(previous.event) + getEventOrderValue(next.event)) / 2
      : previous ? getEventOrderValue(previous.event) + 1 : getEventOrderValue(next!.event) - 1
    updateEventOrderValue(moved.event.id, value, dateKey)
  }

  return (
    <div className="space-y-6">
      {/* Time-specific Events Section - Now displayed first */}
      {timed.length > 0 && (
        <div>
          <h4 className="section-label mb-1.5">Scheduled</h4>
          <div className="space-y-1.5">
            {timed.map(({ event, schedule }) => (
              <EventCard
                key={keyFor(event)}
                event={event}
                schedule={schedule}
                date={date}
                showLocalTime={showLocalTime}
                overrideInfo={eventOverrideIndex[event.id]}
              />
            ))}
          </div>
        </div>
      )}

      {/* All-day Events Section - Now displayed second */}
      {allDay.length > 0 && (
        <div>
          <h4 className="section-label mb-1.5">All-day</h4>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleAllDayDragEnd}
            modifiers={[restrictToVerticalAxis]}
          >
            <SortableContext items={allDay.map(({ event }) => keyFor(event))} strategy={verticalListSortingStrategy}>
              <div className="space-y-1.5">
                {allDay.map(({ event, schedule }) => (
                  <SortableAllDayEventCard key={keyFor(event)} sortId={keyFor(event)} event={event}>
                    <EventCard
                      event={event}
                      schedule={schedule}
                      date={date}
                      showLocalTime={showLocalTime}
                      overrideInfo={eventOverrideIndex[event.id]}
                    />
                  </SortableAllDayEventCard>
                ))}
              </div>
            </SortableContext>
          </DndContext>
        </div>
      )}

      {/* Empty state message */}
      {allDay.length === 0 && timed.length === 0 && (
        <div className="text-center py-6 text-muted-foreground">
          No events scheduled for this day. Click &quot;Add Event&quot; to create one.
        </div>
      )}
    </div>
  )
}

function SortableAllDayEventCard({ sortId, event, children }: { sortId: string; event: any; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: sortId,
  })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    position: "relative" as const,
    zIndex: isDragging ? 1 : "auto",
  }

  return (
    <div ref={setNodeRef} style={style} className="group relative pl-8">
      <button
        type="button"
        className="absolute left-0 top-0 bottom-0 flex w-8 cursor-move items-center justify-center text-muted-foreground hover:text-foreground"
        aria-label={`Drag ${getEventTitleForSort(event)}`}
        title="Drag to reorder"
        {...attributes}
        {...listeners}
      >
        <GripVertical size={16} />
      </button>
      {children}
    </div>
  )
}
