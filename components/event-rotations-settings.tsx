import { useEffect, useState } from "react"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { useTagData } from "@/hooks/use-tag-data"
import { useEvents } from "@/hooks/use-events"
import { loadDateScopedConfiguration } from "@/lib/date-scoped-config"
import {
  applyEventRotationsDraft,
  buildEventRotationsDraft,
  type EventRotations,
} from "@/lib/event-rotations-draft"
import {
  applyStoredEventRotationsDraft,
  readStoredEventRotationsDraft,
} from "@/lib/stored-event-rotations"
import { listAdminEnabledTags, writeEventRotationsDraft } from "@/lib/scoped-storage"
import { recurrenceDateKeyToOffset } from "@/lib/recurrence-utils"
import {
  addDateKeyDays,
  resolveRecurrenceDateKey,
  weekdayForDateKey,
} from "@/lib/serenity-engine/core"
import { deepMergeJson } from "@/lib/serenity-engine/composition"
import { validateEventRotations } from "@/lib/serenity-engine/event-rotations"
import { rotationTitlesForDate } from "@/lib/event-rotations-preview"
import { formatInAppTimezone } from "@/lib/date-utils"

export function EventRotationsSettings() {
  const { tag } = useTagData()
  const [selected, setSelected] = useState(tag)
  const tags = [...new Set([tag, ...listAdminEnabledTags()])].sort()
  return (
    <section className="space-y-3 rounded-lg border p-4" aria-labelledby="event-rotations-heading">
      <h3 id="event-rotations-heading" className="font-semibold">
        Event rotations
      </h3>
      {tags.length > 1 && (
        <label className="block text-sm">
          Settings for tag
          <select
            className="block w-full rounded-md border bg-background p-2 sm:max-w-xs"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            {tags.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
      )}
      <RotationForm key={selected} tag={selected} />
    </section>
  )
}

function RotationForm({ tag }: { tag: string }) {
  const { reload, tag: activeTag } = useTagData()
  const [source, setSource] = useState<Awaited<ReturnType<typeof loadDateScopedConfiguration>>>()
  const [candidate, setCandidate] = useState<EventRotations>({})
  const [error, setError] = useState("")
  const [status, setStatus] = useState("")
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let disposed = false
    loadDateScopedConfiguration(tag, {
      includeStoredOperations: true,
      includeShinysDrafts: true,
      includeEventRotationsDrafts: false,
    })
      .then((value) => {
        if (disposed) return
        setSource({
          ...value,
          layers: value.layers.map((layer, i) =>
            i === value.layers.length - 1
              ? layer
              : { ...layer, config: applyStoredEventRotationsDraft(layer.tag, layer.config!) },
          ),
        })
        setCandidate(
          applyEventRotationsDraft(value.layers.at(-1)!.config!, readStoredEventRotationsDraft(tag))
            .eventRotations ?? {},
        )
        setError("")
      })
      .catch((err) => {
        if (!disposed) setError(String(err))
      })
    const published = (event: Event) => {
      if ((event as CustomEvent).detail.tag === tag) setAttempt((n) => n + 1)
    }
    window.addEventListener("event-rotations-published", published)
    return () => {
      disposed = true
      window.removeEventListener("event-rotations-published", published)
    }
  }, [tag, attempt])
  if (!source)
    return (
      <div>
        <p role={error ? "alert" : "status"}>{error || "Loading rotation settings..."}</p>
        {error && (
          <Button type="button" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
            Retry
          </Button>
        )}
      </div>
    )
  const leaf = source.layers.at(-1)!
  const tags = source.layers.reduce(
    (config, layer) => deepMergeJson(config, { tags: layer.config?.tags ?? {} }),
    { tags: {} },
  )
  const today = formatInAppTimezone(new Date(), "yyyy-MM-dd")
  const monday = addDateKeyDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7))
  const change = (key: keyof EventRotations, value: any) => {
    setCandidate({ ...candidate, [key]: value })
    setStatus("")
  }
  const draft = buildEventRotationsDraft(leaf.config!, candidate)
  const layers = source.layers.map((layer, i) =>
    i === source.layers.length - 1
      ? { ...layer, config: applyEventRotationsDraft(layer.config!, draft) }
      : layer,
  )
  let preview: { date: string; titles: string }[] = []
  let previewError = ""
  try {
    validateEventRotations(candidate, tags)
    preview = Array.from({ length: 14 }, (_, i) => {
      const date = addDateKeyDays(today, i)
      return {
        date,
        titles:
          rotationTitlesForDate(layers, date, tag).join("; ") || "No rotation events",
      }
    })
  } catch (err) {
    previewError = err instanceof Error ? err.message : String(err)
  }
  const save = async () => {
    setBusy(true)
    setError("")
    try {
      if (previewError) throw new Error(previewError)
      writeEventRotationsDraft(tag, draft)
      setStatus(`Saved locally for ${tag}. Use Publish for this tag to share the rotation.`)
      await Promise.all([useEvents.getState().initializeFromConfig(true), reload(true)])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-3 text-sm">
      <p>
        Reference dates use server time (GMT−2) and must be Mondays. Settings apply during this
        tag’s date range.
      </p>
      {(["hotDeals", "alternating"] as const).map((key) => {
        const value = candidate[key]
        const state = value === undefined ? "inherit" : value === null ? "disabled" : "override"
        let reference = monday
        try {
          if (value) reference = resolveRecurrenceDateKey(value.startTag, value.startOffset, tags)
        } catch {
          reference = ""
        }
        return (
          <fieldset key={key} className="space-y-2 rounded border p-3" disabled={busy}>
            <legend className="px-1 font-medium">
              {key === "hotDeals" ? "Hot Deals" : "Zombie / General’s Trial and Sunday events"}
            </legend>
            <label className="block">
              Setting
              <select
                className="ml-2 rounded border bg-background p-2"
                value={state}
                onChange={(e) =>
                  change(
                    key,
                    e.target.value === "inherit"
                      ? undefined
                      : e.target.value === "disabled"
                        ? null
                        : key === "hotDeals"
                          ? {
                              mode: "season",
                              startTag: tag,
                              startOffset: recurrenceDateKeyToOffset(monday, tag, tags),
                              week: 1,
                            }
                          : {
                              startTag: tag,
                              startOffset: recurrenceDateKeyToOffset(monday, tag, tags),
                              first: "zombie",
                            },
                  )
                }
              >
                <option value="inherit">Inherit</option>
                <option value="disabled">Disabled</option>
                <option value="override">Override</option>
              </select>
            </label>
            {value && (
              <div className="grid gap-2 sm:grid-cols-2">
                <label>
                  Reference Monday
                  <Input
                    type="date"
                    value={reference}
                    onChange={(e) => {
                      try {
                        if (weekdayForDateKey(e.target.value) !== "monday")
                          throw new Error("Choose a Monday.")
                        change(key, {
                          ...value,
                          startTag: tag,
                          startOffset: recurrenceDateKeyToOffset(e.target.value, tag, tags),
                        })
                        setError("")
                      } catch (err) {
                        setError(String(err))
                      }
                    }}
                  />
                </label>
                {key === "hotDeals" && "mode" in value && (
                  <>
                    <label>
                      Mode
                      <select
                        className="block w-full rounded border bg-background p-2"
                        value={value.mode}
                        onChange={(e) => change(key, { ...value, mode: e.target.value, week: 1 })}
                      >
                        <option value="season">Season</option>
                        <option value="offseason">Off-season</option>
                      </select>
                    </label>
                    <label>
                      Week at reference
                      <Input
                        type="number"
                        min={1}
                        max={value.mode === "season" ? 8 : 4}
                        value={value.week}
                        onChange={(e) => change(key, { ...value, week: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      Season source (optional)
                      <select
                        className="block w-full rounded border bg-background p-2"
                        value={value.season ?? ""}
                        onChange={(e) => {
                          const next = { ...value }
                          if (e.target.value) next.season = Number(e.target.value)
                          else delete next.season
                          change(key, next)
                        }}
                      >
                        <option value="">Standard</option>
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                {key === "alternating" && "first" in value && (
                  <label>
                    Reference week
                    <select
                      className="block w-full rounded border bg-background p-2"
                      value={value.first}
                      onChange={(e) => change(key, { ...value, first: e.target.value })}
                    >
                      <option value="zombie">Zombie Invasion</option>
                      <option value="trial">General’s Trial</option>
                    </select>
                  </label>
                )}
              </div>
            )}
          </fieldset>
        )
      })}
      <Button type="button" disabled={busy || !!previewError} onClick={save}>
        {busy ? "Saving..." : "Save rotation settings"}
      </Button>
      {(error || previewError) && (
        <p role="alert" className="text-destructive">
          {error || previewError}
        </p>
      )}
      {status && (
        <p role="status">
          {status}{" "}
          {tag !== activeTag && (
            <a className="underline" href={`?tag=${encodeURIComponent(tag)}`}>
              Open {tag}
            </a>
          )}
        </p>
      )}
      <details>
        <summary>14-day preview (server time)</summary>
        <ul className="mt-2 space-y-1">
          {preview.map((day) => (
            <li key={day.date}>
              <time>{day.date}</time>: {day.titles}
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}
