"use client"

import { useEffect, useId, useMemo, useRef, useState } from "react"
import { ChevronDown, Pencil, Plus, Trash2, X } from "lucide-react"
import { v4 as uuidv4 } from "uuid"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { formatInAppTimezone, getAppTodayKey } from "@/lib/date-utils"
import { addDateKeyDays, validateDateKey, type TagConfig } from "@/lib/serenity-engine/core"
import { composeEventsForDate, type ConfigurationLayer } from "@/lib/serenity-engine/composition"
import { resolveExceptions, type EventException } from "@/lib/serenity-engine/exceptions"

type Changes = NonNullable<EventException["changes"]>
type Field = keyof Changes
type EditorEvent = Record<string, any> & { id: string; title: string; exceptions?: EventException[] }
const fields = {
  title: "Title",
  tomorrowTitle: "Previous day reminder title",
  endOfDayTitle: "End of day reminder title",
  color: "Color",
  order_value: "Order",
  titleSuffix: "Title suffix",
  startTime: "Start time",
  endTime: "End time",
  isAllDay: "All day",
  description: "Description",
  includeOnWebsite: "Website",
  includeInBriefing: "Briefing",
  remindTomorrow: "Previous day reminder",
  remindEndOfDay: "End of day reminder",
} satisfies Record<Field, string>
const weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
const whenLabels = { first: "First day", final: "Final day", weekday: "Day of week", date: "Specific date" }
const actionLabels = { change: "Change settings", cancel: "Cancel occurrence", move: "Move occurrence", include: "Include occurrence" }
const selectClass = "h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm"
const empty: EventException[] = []
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const isValidDate = (value?: string): value is string => {
  try { return !!value && validateDateKey(value) === value } catch { return false }
}
const displayDate = (date?: string, format = "MMM d, yyyy") =>
  isValidDate(date) ? formatInAppTimezone(new Date(date + "T12:00:00-02:00"), format) : "Choose date"

function whenSummary(rule: EventException) {
  if (rule.when === "date") return displayDate(rule.date)
  if (rule.when === "weekday") return "Every " + (rule.weekdays ?? []).map(capitalize).join(", ")
  return whenLabels[rule.when]
}

function changeSummary(rule: EventException) {
  if (rule.action === "cancel") return actionLabels.cancel
  const details = rule.action === "move" ? ["Move to " + displayDate(rule.toDate)] : []
  for (const [key, value] of Object.entries(rule.changes ?? {})) {
    if (key === "titleSuffix") details.push("Append “" + value + "” to title")
    else if (key === "startTime") details.push("Start at " + value + " server time")
    else if (key === "endTime") details.push(value ? "End at " + value + " server time" : "Clear end time")
    else if (key === "description") details.push(value ? "Change description" : "Clear description")
    else if (typeof value === "boolean") details.push(fields[key as Field] + (value ? " on" : " off"))
    else details.push(fields[key as Field] + ": " + value)
  }
  return details.join(" · ")
}

function validateRule(rule: EventException) {
  if (rule.when === "date" && !isValidDate(rule.date)) return "Choose a source date."
  if (rule.when === "weekday" && !rule.weekdays?.length) return "Choose at least one weekday."
  if (rule.action === "include" && rule.when !== "date") return "Choose a specific date to include an occurrence."
  if (rule.action === "move") {
    if (rule.when !== "date" || !isValidDate(rule.toDate)) return "Choose a destination date."
    if (rule.toDate === rule.date) return "Choose a destination different from the source date."
  }
  if (rule.action !== "cancel") {
    if (rule.action === "change" && !Object.keys(rule.changes ?? {}).length) return "Choose at least one field to change."
    if (rule.changes?.titleSuffix !== undefined && !rule.changes.titleSuffix.trim()) return "Enter a title suffix."
    if (rule.changes?.startTime !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.changes.startTime)) return "Enter a start time."
    if (rule.changes?.endTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.changes.endTime)) return "Enter a valid end time."
  }
  return ""
}

function withRule(rules: EventException[], rule: EventException) {
  return rules.some(item => item.id === rule.id)
    ? rules.map(item => item.id === rule.id ? rule : item)
    : [...rules, rule]
}

function isExpired(rule: EventException, today: string) {
  return rule.when === "date" && !!rule.date && rule.date < today &&
    (rule.action !== "move" || (!!rule.toDate && rule.toDate < today))
}

function AgendaPreview({ event, layers, config, start, onStart }: {
  event: EditorEvent; layers: ConfigurationLayer[]; config: TagConfig; start: string; onStart: (date: string) => void
}) {
  const result = useMemo(() => {
    if (!isValidDate(start)) return { rows: [] }
    try {
      // Compose the unsaved event in isolation with the selected tag's real rotation settings.
      const previewLayers = layers.map((layer, index) => ({
        ...layer,
        eventOperations: {
          ownedEventsById: index === layers.length - 1 ? { [event.id]: JSON.parse(JSON.stringify(event)) } : {},
          inheritedOverridesById: {},
          inheritedDeletedIds: [],
        },
      }))
      const materialized = new Map<string, { event: EditorEvent; tagConfig: TagConfig }>()
      const sourceFor = (date: string) => {
        const cached = materialized.get(date)
        if (cached) return cached
        const composed = previewLayers.length ? composeEventsForDate({ layers: previewLayers, date }) : undefined
        const source = { event: (composed?.events[0] as EditorEvent) ?? event, tagConfig: composed?.tagConfig ?? config }
        materialized.set(date, source)
        return source
      }
      const rows: { date: string; text: string; muted?: boolean; detail?: string }[] = []
      for (let index = 0; index < 7; index++) {
        const date = addDateKeyDays(start, index)
        const source = sourceFor(date)
        const occurrences = resolveExceptions(source.event, date, source.tagConfig, sourceFor)
        const base = resolveExceptions({ ...source.event, exceptions: [] }, date, source.tagConfig)
        if (base.length && !occurrences.some(item => item.occurrenceSourceDate === date)) {
          const move = source.event.exceptions?.findLast(rule => rule.when === "date" && rule.date === date && rule.action === "move")
          const destination = move?.toDate && sourceFor(move.toDate)
          const didMove = destination && resolveExceptions(destination.event, move!.toDate!, destination.tagConfig, sourceFor)
            .some(item => item.occurrenceSourceDate === date)
          rows.push({ date, text: didMove ? "Moved to " + displayDate(move?.toDate) : "Cancelled", muted: true })
        }
        for (const item of occurrences) {
          const time = item.isAllDay ? "All day" : [item.startTime, item.endTime].filter(Boolean).join("–")
          const detail = [
            item.occurrenceSourceDate !== date && "Moved from " + displayDate(item.occurrenceSourceDate),
            item.includeOnWebsite === false && "Hidden on website",
            item.includeInBriefing === false && "Excluded from briefing",
            item.remindTomorrow && "Previous day reminder: " + (item.tomorrowTitle?.trim() || item.title),
            item.remindEndOfDay && "End of day reminder: " + (item.endOfDayTitle?.trim() || item.title),
          ].filter(Boolean).join(" · ")
          rows.push({ date, text: [time, item.title].filter(Boolean).join(" · "), detail })
        }
      }
      return { rows }
    } catch (error) {
      return { rows: [], error: error instanceof Error ? error.message : "Preview unavailable." }
    }
  }, [event, layers, config, start])
  return <div className="space-y-3 border-t pt-4">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <h4 className="font-semibold">Agenda preview</h4>
      <label className="text-xs text-muted-foreground">Week starting
        <Input type="date" value={start} onChange={e => onStart(e.target.value)} className="mt-1 h-8 w-auto" />
      </label>
    </div>
    {result.error ? <p className="text-sm text-destructive">{result.error}</p> : result.rows.length
      ? <ul className="divide-y rounded-md border text-sm">{result.rows.map((row, i) => <li key={row.date + i}
        className="grid gap-1 px-3 py-2 sm:grid-cols-[7rem_1fr]">
        <span className="font-medium">{displayDate(row.date, "EEE, MMM d")}</span>
        <span className={row.muted ? "text-muted-foreground" : "break-words"}>{row.text}
          {row.detail && <small className="block text-muted-foreground">{row.detail}</small>}</span>
      </li>)}</ul> : <p className="text-sm text-muted-foreground">No occurrences in this week.</p>}
    <p className="text-xs text-muted-foreground">Server time (GMT−2)</p>
  </div>
}

export function EventExceptions({ event, onChange, initialExceptionDate, contextDate, config, layers, onEditingChange }: {
  event: EditorEvent
  onChange: (rules: EventException[]) => void
  initialExceptionDate?: string
  contextDate: string
  config: TagConfig
  layers: ConfigurationLayer[]
  onEditingChange: (editing: boolean) => void
}) {
  const rules = event.exceptions ?? empty
  const today = getAppTodayKey()
  const createRule = (date?: string): EventException =>
    date ? { id: uuidv4(), when: "date", date, action: "change" } : { id: uuidv4(), when: "first", action: "change" }
  const [open, setOpen] = useState(!!initialExceptionDate)
  const [showExpired, setShowExpired] = useState(!!initialExceptionDate && initialExceptionDate < today)
  const [draft, setDraft] = useState<EventException | null>(() => initialExceptionDate
    ? rules.find(item => item.when === "date" && item.date === initialExceptionDate) ?? createRule(initialExceptionDate) : null)
  const [previewStart, setPreviewStart] = useState(initialExceptionDate ?? contextDate)
  const [error, setError] = useState("")
  const [addingField, setAddingField] = useState(false)
  const panelRef = useRef<HTMLHeadingElement>(null)
  const listId = useId()
  const editing = draft !== null
  useEffect(() => {
    onEditingChange(editing)
    if (editing) panelRef.current?.focus()
    return () => onEditingChange(false)
  }, [editing, onEditingChange])
  const expiredCount = rules.filter(rule => isExpired(rule, today)).length
  const visibleRules = rules.filter(rule => showExpired || !isExpired(rule, today))
  const draftRules = useMemo(() => draft && !validateRule(draft) ? withRule(rules, draft) : rules, [draft, rules])
  const previewEvent = useMemo(() => ({ ...event, exceptions: draftRules }), [event, draftRules])
  const editRule = (value: EventException | null) => {
    setDraft(value)
    setError("")
    setAddingField(false)
    if (value?.date) setPreviewStart(value.date)
  }
  const changeDraft = (value: EventException) => { setDraft(value); setError("") }
  const changeField = (field: Field, value: boolean | string | number) => {
    if (draft) changeDraft({ ...draft, changes: { ...draft.changes, [field]: value } })
  }
  const removeField = (field: Field) => {
    if (!draft) return
    const changes = { ...draft.changes }
    delete changes[field]
    changeDraft({ ...draft, changes })
  }
  const apply = () => {
    if (!draft) return
    const problem = validateRule(draft)
    if (problem) { setError(problem); return }
    onChange(withRule(rules, draft))
    editRule(null)
  }
  const availableFields = (Object.keys(fields) as Field[]).filter(field => draft?.changes?.[field] === undefined)
  return <section className="min-w-0 space-y-3 rounded-lg border p-3 sm:p-4" aria-label="Event exceptions">
    <button type="button" aria-expanded={open} aria-controls={listId} className="flex items-center gap-2 text-lg font-semibold"
      onClick={() => setOpen(!open)}>
      <ChevronDown className={'h-4 w-4 transition-transform ' + (open ? '' : '-rotate-90')} /> Exceptions · {rules.length}
    </button>
    <div id={listId} hidden={!open}>
      <div className={draft ? "grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : "min-w-0"}>
        <div className="min-w-0 space-y-3">
          {expiredCount > 0 && <button type="button" onClick={() => setShowExpired(!showExpired)}
            className="text-sm text-muted-foreground underline underline-offset-2">{showExpired ? "Hide" : "Show"} expired ({expiredCount})</button>}
          <ul className="space-y-2">{visibleRules.map(rule => <li key={rule.id}>
            <button type="button" disabled={editing && rule.id !== draft.id} onClick={() => editRule(rule)}
              className={'flex w-full items-center gap-3 rounded-md border p-3 text-left text-sm disabled:opacity-60 ' + (rule.id === draft?.id ? 'border-primary bg-primary/10' : 'bg-muted/30 hover:bg-muted')}>
              <span className="grid min-w-0 flex-1 gap-1 sm:grid-cols-[minmax(6rem,0.7fr)_minmax(0,1fr)]">
                <strong>{whenSummary(rule)}</strong><span className={rule.action === "cancel" ? "text-destructive" : "break-words"}>{changeSummary(rule)}</span>
              </span><Pencil className="h-4 w-4 shrink-0" />
            </button>
          </li>)}</ul>
          <Button type="button" disabled={editing} variant="outline" onClick={() => editRule(createRule())}>
            <Plus className="mr-1 h-4 w-4" /> Add exception
          </Button>
          <AgendaPreview event={previewEvent} layers={layers} config={config} start={previewStart} onStart={setPreviewStart} />
        </div>
        {draft && <div className="min-w-0 space-y-4 rounded-lg border bg-muted/20 p-4" onKeyDown={e => {
          if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") { e.preventDefault(); apply() }
        }}>
          <div className="flex items-center justify-between gap-2">
            <h4 tabIndex={-1} ref={panelRef} className="text-lg font-semibold">{rules.some(item => item.id === draft.id) ? "Edit exception" : "Add exception"}</h4>
            <Button type="button" size="icon" variant="ghost" aria-label="Close exception editor" onClick={() => editRule(null)}><X className="h-4 w-4" /></Button>
          </div>
          <label className="block space-y-1 text-sm font-medium"><span>When</span>
            <select className={selectClass} value={draft.when} onChange={e => {
              const when = e.target.value as EventException["when"]
              const { date, weekdays: selectedDays, toDate, ...rest } = draft
              changeDraft({ ...rest, when, action: (rest.action === "move" || rest.action === "include") && when !== "date" ? "change" : rest.action,
                ...(when === "date" && { date: date || previewStart || today, ...(toDate && { toDate }) }),
                ...(when === "weekday" && { weekdays: selectedDays ?? [] }) })
            }}>{Object.entries(whenLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
          </label>
          {draft.when === "date" && <label className="block text-sm">Occurrence date<Input type="date" value={draft.date ?? ""}
            onChange={e => { changeDraft({ ...draft, date: e.target.value }); if (e.target.value) setPreviewStart(e.target.value) }} /></label>}
          {draft.when === "weekday" && <div role="group" aria-label="Weekdays" className="grid grid-cols-7 gap-1">
            {weekdays.map(day => {
              const selected = draft.weekdays?.includes(day) === true
              return <Button type="button" key={day} size="sm" variant={selected ? "default" : "outline"} className="h-9 px-0"
                aria-label={capitalize(day)} aria-pressed={selected} onClick={() => changeDraft({ ...draft,
                  weekdays: weekdays.filter(d => d === day ? !selected : draft.weekdays?.includes(d)) })}>
                {capitalize(day.slice(0, 2))}
              </Button>
            })}
          </div>}
          <label className="block space-y-1 text-sm font-medium"><span>Action</span>
            <select className={selectClass} value={draft.action} onChange={e => {
              const action = e.target.value as EventException["action"]
              const { toDate, changes, ...rest } = draft
              changeDraft({ ...rest, action, ...(action === "move" && { toDate: toDate ?? "" }),
                ...(action !== "cancel" && changes && { changes }) })
            }}>{Object.entries(actionLabels).filter(([key]) => (key !== "move" && key !== "include") || draft.when === "date").map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
          </label>
          {draft.action === "move" && <label className="block text-sm">Move to date<Input type="date" value={draft.toDate ?? ""} onChange={e => {
            changeDraft({ ...draft, toDate: e.target.value }); if (e.target.value) setPreviewStart(e.target.value)
          }} /></label>}
          {draft.action !== "cancel" && <div className="space-y-3">
            <h5 className="font-semibold">Changes</h5>
            {(Object.keys(draft.changes ?? {}) as Field[]).map(field => {
              const value = draft.changes![field]!
              return <div key={field} className="flex items-end gap-1">
                <label className="block min-w-0 flex-1 space-y-1 text-sm"><span>{fields[field]}</span>
                {typeof value === "boolean" ? <select className={selectClass} value={String(value)} onChange={e => changeField(field, e.target.value === "true")}>
                  <option value="true">On</option><option value="false">Off</option></select>
                  : typeof value === "number" ? <Input type="number" step="any" value={value} onChange={e => changeField(field, Number(e.target.value))} />
                  : field === "description" ? <Textarea value={value} onChange={e => changeField(field, e.target.value)} />
                  : <Input type={field.endsWith("Time") ? "time" : "text"} value={value} onChange={e => changeField(field, e.target.value)} />}
                </label>
                <Button type="button" size="icon" variant="ghost" aria-label={"Remove " + fields[field]} onClick={() => removeField(field)}><X className="h-4 w-4" /></Button>
              </div>
            })}
            {(draft.changes?.startTime !== undefined || draft.changes?.endTime !== undefined) && <p className="text-xs text-muted-foreground">Server time (GMT−2)</p>}
            {availableFields.length > 0 && (addingField ? <label className="block text-sm">Field to change
              <select autoFocus className={selectClass} value="" onChange={e => {
                const field = e.target.value as Field
                const value = field === "order_value" ? event.order_value ?? 0
                  : field === "title" || field === "color" || field === "tomorrowTitle" || field === "endOfDayTitle" ? event[field] ?? ""
                  : field === "titleSuffix" || field === "description" ? (field === "description" ? event.description ?? "" : "")
                  : field.endsWith("Time") ? event[field] || (field === "startTime" ? "09:00" : "")
                  : !(event[field] ?? (field === "includeInBriefing" || field === "includeOnWebsite"))
                changeField(field, value)
                setAddingField(false)
              }}><option value="" disabled>Select field</option>{availableFields.map(field => <option key={field} value={field}>{fields[field]}</option>)}</select>
            </label> : <Button type="button" variant="ghost" size="sm" className="px-1 text-primary" onClick={() => setAddingField(true)}>
              <Plus className="mr-1 h-4 w-4" />{draft.changes && Object.keys(draft.changes).length ? "Change another field" : "Change a field"}
            </Button>)}
          </div>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
            {rules.some(rule => rule.id === draft.id) && <Button type="button" size="sm" variant="ghost" className="mr-auto text-destructive" onClick={() => {
              onChange(rules.filter(rule => rule.id !== draft.id)); editRule(null)
            }}><Trash2 className="mr-1 h-4 w-4" /> Delete</Button>}
            <Button type="button" variant="outline" size="sm" onClick={() => editRule(null)}>Cancel</Button>
            <Button type="button" size="sm" onClick={apply}>Apply</Button>
          </div>
        </div>}
      </div>
    </div>
  </section>
}
