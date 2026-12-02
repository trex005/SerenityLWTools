/**
 * Event Card Component
 *
 * This component displays a single event as a card with edit and delete options.
 * It's used in the DayAgenda component to display events.
 */
"use client"

import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Edit, Trash2, Archive, CalendarClock, Mail, Globe } from "lucide-react"
import { useEvents } from "@/hooks/use-events"
import { useTagData } from "@/hooks/use-tag-data"
import { useState, type MouseEvent } from "react"
import { EventDialog } from "@/components/event-dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { formatRecurrence } from "@/lib/recurrence-utils"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import type { DiffInfo } from "@/lib/config-diff"
import { formatEventTimeLocally, formatInAppTimezone } from "@/lib/date-utils"

// Update the EventCardProps interface to include showLocalTime
interface EventCardProps {
  event: any // The event to display
  schedule: any // Authored event for series and occurrence editing
  date: Date // The specific date being displayed
  showLocalTime?: boolean
  overrideInfo?: DiffInfo
}

// Update the function signature to include the new prop
export function EventCard({ event, schedule, date, showLocalTime = false, overrideInfo }: EventCardProps) {
  // State for dialogs
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)

  const [editOccurrence, setEditOccurrence] = useState(false)
  const { deleteEvent, archiveEvent } = useEvents()
  const { tagConfig } = useTagData()
  const hasOverrides = Boolean(overrideInfo?.overrideKeys?.length)
  const overrideKeys = overrideInfo?.overrideKeys ?? []
  const { isAllDay, startTime, endTime, description } = event

  /**
   * Helper function to check if the event is included on the website for the current day/date
   */
  const isIncludedOnWebsite = () => {
    if (event.includeOnWebsite === false) {
      return false
    }
    return true
  }

  /**
   * Helper to check if the event is included in the briefing for this day/date
   */
  const isIncludedInBriefing = () => {
    if (event.includeInBriefing === false) {
      return false
    }
    return true
  }

  /**
   * Function to handle edit button click
   * Opens the edit dialog
   */
  const handleEditClick = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setEditOccurrence(false)
    setEditDialogOpen(true)
  }

  /**
   * Function to handle delete button click
   * Opens the delete confirmation dialog or deletes directly if shift key is pressed
   */
  const handleDeleteClick = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    console.log("Delete button clicked for event:", event.id)

    // If shift key is pressed, delete without confirmation
    if (e.shiftKey) {
      deleteEvent(event.id, date ? formatInAppTimezone(date, "yyyy-MM-dd") : undefined)
    } else {
      setDeleteDialogOpen(true)
    }
  }

  /**
   * Function to handle delete confirmation
   * Deletes the event and closes the dialog
   */
  const confirmDelete = () => {
    console.log("Deleting event:", event.id)
    deleteEvent(event.id, date ? formatInAppTimezone(date, "yyyy-MM-dd") : undefined)
    setDeleteDialogOpen(false)
  }

  /**
   * Function to handle archive button click
   * Archives the event
   */
  const handleArchiveClick = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    console.log("Archive button clicked for event:", event.id)
    archiveEvent(event.id, date ? formatInAppTimezone(date, "yyyy-MM-dd") : undefined)
  }

  const editThisOccurrence = () => {
    setEditOccurrence(true)
    setEditDialogOpen(true)
  }

  return (
    <>
      {/* Event Card */}
      <Card className="relative">
        <CardContent className="p-3">
          <div className="flex items-start">
            <div className="flex-1">
              <div className="flex justify-between items-start">
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="font-medium">{event.title}</h4>
                    {hasOverrides && (
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Badge className="text-muted-foreground border-border bg-muted/60 dark:bg-muted/40">
                              Overridden
                            </Badge>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-xs">
                            <p className="text-xs">
                              Overridden fields:{" "}
                              {overrideKeys.length ? overrideKeys.join(", ") : "multiple properties"}
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    )}
                    <span
                      title={isIncludedOnWebsite() ? "Included on website" : "Hidden from website"}
                      className="inline-flex"
                    >
                      <Globe
                        size={14}
                        className={`text-muted-foreground ${isIncludedOnWebsite() ? "opacity-100" : "opacity-20"}`}
                      />
                    </span>
                    <span
                      title={isIncludedInBriefing() ? "Included in briefing" : "Excluded from briefing"}
                      className="inline-flex"
                    >
                      <Mail
                        size={14}
                        className={`text-muted-foreground ${isIncludedInBriefing() ? "opacity-100" : "opacity-20"}`}
                      />
                    </span>
                  </div>
                  {!isAllDay && startTime && (
                    <div className="text-sm text-muted-foreground relative">
                      <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                        <button type="button" onClick={editThisOccurrence} className="hover:underline">
                          Server time {startTime}{endTime ? `?${endTime}` : ""}
                        </button>
                        {showLocalTime && (
                          <span>
                            Local time {formatEventTimeLocally(date, startTime)}
                            {endTime ? ` ? ${formatEventTimeLocally(date, endTime)}` : ""}
                          </span>
                        )}
                      </span>
                    </div>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="flex gap-1 relative z-20">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={editThisOccurrence}
                    aria-label="Edit this occurrence"
                    title="Edit this occurrence"
                    className="event-card_button relative z-20"
                  >
                    <CalendarClock size={16} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handleEditClick}
                    aria-label="Edit event series"
                    title="Edit event series"
                    type="button"
                    className="event-card_button relative z-20"
                  >
                    <Edit size={16} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handleArchiveClick}
                    aria-label="Archive event"
                    type="button"
                    className="event-card_button relative z-20"
                  >
                    <Archive size={16} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handleDeleteClick}
                    aria-label="Delete event"
                    type="button"
                    className="event-card_button relative z-20 text-destructive hover:text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 size={16} />
                  </Button>
                </div>
              </div>

              {/* Event Description */}
              {description && <p className="text-sm mt-2 text-muted-foreground whitespace-pre-line">{description}</p>}

              {/* Recurrence Information */}
              {formatRecurrence(event, tagConfig ?? {}) && (
                <div className="text-xs text-primary/70 mt-1 flex items-center">
                  <span className="mr-1">↻</span> {formatRecurrence(event, tagConfig ?? {})}
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Edit Dialog */}
      <EventDialog
        event={schedule}
        initialExceptionDate={editOccurrence ? event.occurrenceSourceDate : undefined}
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
        initialDate={date}
      />

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Event</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete the series &quot;{schedule.title}&quot;? This action cannot be undone.
              <br />
              <br />
              <span className="text-sm italic">
                Tip: To skip this confirmation in the future, hold the Shift key while clicking the delete icon.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
