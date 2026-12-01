import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { addMissingShinysTemplates } from "@/lib/shinys-templates"
import { useEvents } from "@/hooks/use-events"
import { useTagData } from "@/hooks/use-tag-data"
import { loadConfigLayers, loadDateScopedConfiguration } from "@/lib/date-scoped-config"
import { applyShinysDraft, refreshShinysDraft } from "@/lib/shinys-draft"
import { applyStoredShinysDraft } from "@/lib/stored-shinys"
import { listAdminEnabledTags, readStoredEventOperations, writeShinysDraft } from "@/lib/scoped-storage"
import { resolveRecurrenceDateKey } from "@/lib/serenity-engine/core"
import { formatShinysTitle, getShinysServersForDate, resolveShinysSettings } from "@/lib/serenity-engine/shinys"

export function ShinysSettings() {
  const { tag: activeTag } = useTagData()
  const [selectedTag, setSelectedTag] = useState(activeTag)
  const tags = [...new Set([activeTag, ...listAdminEnabledTags()])].sort()
  return (
    <section className="space-y-3 rounded-lg border p-4" aria-labelledby="shinys-heading">
      <h3 className="font-semibold" id="shinys-heading">SHINYs rotation</h3>
      {tags.length > 1 && (
        <label className="block space-y-1 text-sm">
          <span>Settings for tag</span>
          <select className="block w-full rounded-md border bg-background p-2 sm:max-w-xs" value={selectedTag}
            onChange={(event) => setSelectedTag(event.target.value)}>
            {tags.map((tag) => <option key={tag}>{tag}</option>)}
          </select>
        </label>
      )}
      <TagSettings key={selectedTag} tag={selectedTag} />
    </section>
  )
}

type ConfigLayers = Awaited<ReturnType<typeof loadConfigLayers>>
type Model = { published: Record<string, any>; parents: ConfigLayers; publishedParents: ConfigLayers; leaf: Record<string, any>; dates: string[] }

function TagSettings({ tag }: { tag: string }) {
  const { reload, tag: activeTag } = useTagData()
  const [model, setModel] = useState<Model>()
  const [home, setHome] = useState("")
  const [excluded, setExcluded] = useState("")
  const [preview, setPreview] = useState<ReturnType<typeof resolveShinysSettings>>()
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const pending = useRef<AbortController | null>(null)

  useEffect(() => {
    const onPublished = (event: Event) => {
      const { tag: publishedTag } = (event as CustomEvent<{ tag: string }>).detail
      if (publishedTag === tag || model?.parents.some((parent) => parent.tag === publishedTag)) {
        setPreview(undefined)
        setStatus("")
        setError("")
        setModel(undefined)
        setAttempt((previous) => previous + 1)
      }
    }
    window.addEventListener("shinys-published", onPublished)
    return () => window.removeEventListener("shinys-published", onPublished)
  }, [tag, model])

  useEffect(() => {
    const controller = new AbortController()
    pending.current = controller
    loadConfigLayers(tag).then((layers) => {
      if (controller.signal.aborted) return
      const published = layers[layers.length - 1].config
      const leaf = applyStoredShinysDraft(tag, published)
      const parents = layers.slice(0, -1).map((layer) => ({ ...layer, config: applyStoredShinysDraft(layer.tag, layer.config) }))
      const tags = { [tag]: Object.assign({}, ...layers.map(({ config }) => config.tags?.[tag])) }
      const dates = [0, 1, 2].map((offset) => resolveRecurrenceDateKey(tag, offset, { tags }))
      setModel({ published, parents, publishedParents: layers.slice(0, -1), leaf, dates })
      setHome(String(leaf.shinys?.serverId ?? ""))
      setExcluded((leaf.shinys?.excludedServers ?? []).join(", "))
      setError("")
    }).catch((err) => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err))
    })
    return () => controller.abort()
  }, [tag, attempt])

  if (!model) return error
    ? <div><p role="alert">{error}</p><Button type="button" variant="outline" onClick={() => setAttempt(attempt + 1)}>Retry</Button></div>
    : <p role="status" className="text-sm text-muted-foreground">Loading settings...</p>

  const inherited = resolveShinysSettings(model.parents)
  const layers = [...model.parents, { tag, config: model.leaf }]
  const saved = resolveShinysSettings(layers)


  const refresh = async (save: boolean) => {
    const signal = pending.current?.signal
    if (busy || signal?.aborted) return
    setBusy(true)
    setError("")
    setStatus("")
    try {
      const draft = await refreshShinysDraft(model.published, model.parents, home, excluded, fetch, signal, model.publishedParents)
      if (signal?.aborted) return
      const leaf = applyShinysDraft(model.published, draft)
      const settings = resolveShinysSettings([...model.parents, { config: leaf }])
      if (!save) {
        setPreview(settings)
        return
      }
      const source = !model.parents.length ? await loadDateScopedConfiguration(tag) : null
      if (signal?.aborted) return
      const events = source ? addMissingShinysTemplates(
        tag, model.dates[0], settings,
        source.layers[0].eventOperations!, readStoredEventOperations(tag),
      ) : undefined
      writeShinysDraft(tag, draft, events)
      if (events && tag === activeTag) useEvents.setState({ eventOperations: events })
      setPreview(undefined)
      setModel({ ...model, leaf })
      setStatus(`Saved locally for ${tag}. Use Publish for this tag to share the rotation.`)
      await Promise.all([useEvents.getState().initializeFromConfig(true), reload(true)])
    } catch (err) {
      if (!signal?.aborted) setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (!signal?.aborted) setBusy(false)
    }
  }

  const displayed = preview ?? saved
  return (
    <div className="space-y-3 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span>Home server</span>
          <Input value={home} inputMode="numeric" disabled={busy}
            placeholder={inherited.serverId ? `Inherit ${inherited.serverId}` : "Server number"}
            onChange={(event) => { setHome(event.target.value); setPreview(undefined) }} />
          <span className="block text-xs text-muted-foreground">The home server is always excluded.{inherited.serverId ? ` Leave blank to inherit ${inherited.serverId}.` : ""}</span>
        </label>
        <label className="space-y-1">
          <span>Additional exclusions for {tag}</span>
          <Input value={excluded} disabled={busy} placeholder="994-995, 1003"
            onChange={(event) => { setExcluded(event.target.value); setPreview(undefined) }} />
          <span className="block text-xs text-muted-foreground">Inherited exclusions: {inherited.explicitlyExcludedServers.join(", ") || "none"}</span>
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => refresh(false)} disabled={busy}>Preview rotation</Button>
        <Button type="button" onClick={() => refresh(true)} disabled={busy}>{busy ? "Refreshing..." : "Refresh and save SHINYs"}</Button>
      </div>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {status && <p role="status">{status} {tag !== activeTag && <a className="underline" href={`?tag=${encodeURIComponent(tag)}`}>Open {tag}</a>}</p>}
      {displayed.snapshot && (
        <div className="space-y-1">
          <h4 className="font-medium">{preview ? "Preview" : "Saved rotation"} for servers {displayed.snapshot.group.join("-")}</h4>
          <ul className="space-y-1">{model.dates.map((date) => (
            <li key={date}><time className="mr-2 tabular-nums">{date}</time>{formatShinysTitle(getShinysServersForDate(displayed, date))}</li>
          ))}</ul>
          {!!displayed.snapshot.skipped.length && <p className="text-muted-foreground">Missing or invalid start dates: {displayed.snapshot.skipped.join(", ")}</p>}
        </div>
      )}
    </div>
  )
}
