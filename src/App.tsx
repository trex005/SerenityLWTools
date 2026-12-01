import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { useAdminState } from "@/hooks/use-admin-state"
import { useTagData } from "@/hooks/use-tag-data"
import { AdminAccessTrigger } from "@/components/admin-access-trigger"
import { BrandLogo } from "@/components/brand-logo"
import { DayAgenda } from "@/components/day-agenda"
import { AddEventButton } from "@/components/add-event-button"
import { ReadOnlyDayAgenda } from "@/components/read-only-day-agenda"
import { ReadOnlyTips } from "@/components/read-only-tips"
import { TipsManagement } from "@/components/tips-management"
import { EventsView } from "@/components/events-view"
import { EmailGenerator } from "@/components/email-generator"
import { Reminders } from "@/components/reminders"
import { AdminPanel } from "@/components/admin-panel"
import { PublishDialog } from "@/src/publish-dialog"
import { getTipIdFromLocation } from "@/lib/hash-navigation"
import { OverrideDiffProvider } from "@/hooks/use-override-diff"
import { addAppDays, formatInAppTimezone, getAppToday, getAppTodayKey, getStartOfAppDay, getEndOfAppDay } from "@/lib/date-utils"
import { CalendarRange, ChevronLeft, ChevronRight, CloudUpload, Eye, EyeOff, LogOut } from "lucide-react"
import { useShowLocalTime } from "@/src/local-time"

type MainTab = "agenda" | "tips" | "events" | "mail" | "reminders" | "command"

const PUBLIC_TABS: MainTab[] = ["agenda", "tips"]
const ADMIN_TABS: MainTab[] = ["agenda", "events", "tips", "mail", "reminders", "command"]

const TAB_LABELS: Record<MainTab, string> = {
  agenda: "Agenda",
  events: "Events",
  tips: "Tips",
  mail: "Mail",
  reminders: "Reminders",
  command: "Command",
}

export function App() {
  const { adminMode } = useAdminState()
  const { brandLabel } = useTagData()
  const [activeTab, setActiveTab] = useState<MainTab>(() =>
    typeof window !== "undefined" && getTipIdFromLocation() ? "tips" : "agenda",
  )
  const [publishOpen, setPublishOpen] = useState(false)
  const [agendaRange, setAgendaRange] = useState<[Date, Date]>(() => {
    const today = getAppToday()
    return [today, addAppDays(today, 6)]
  })
  const [agendaDay, setAgendaDay] = useState(getAppTodayKey)

  useEffect(() => {
    if (!adminMode && !PUBLIC_TABS.includes(activeTab)) {
      setActiveTab("agenda")
    }
  }, [adminMode, activeTab])

  const tabs = adminMode ? ADMIN_TABS : PUBLIC_TABS

  return (
    <div className="flex min-h-screen flex-col">
      <TopBar
        adminMode={adminMode}
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onPublish={() => setPublishOpen(true)}
      />

      <main className="mx-auto w-full max-w-5xl flex-1 px-3 pb-10 pt-4 sm:px-4">
        {activeTab === "agenda" && (
          <AgendaView
            adminMode={adminMode}
            range={agendaRange}
            setRange={setAgendaRange}
            activeDay={agendaDay}
            setActiveDay={setAgendaDay}
          />
        )}
        {activeTab === "tips" &&
          (adminMode ? <TipsManagement forceRefresh="0" /> : <ReadOnlyTips forceRefresh="0" />)}
        {adminMode && activeTab === "events" && <EventsView />}
        {adminMode && activeTab === "mail" && <EmailGenerator />}
        {adminMode && activeTab === "reminders" && <Reminders />}
        {adminMode && activeTab === "command" && (
          <OverrideDiffProvider>
            <AdminPanel />
          </OverrideDiffProvider>
        )}
      </main>

      <footer className="mt-4 border-t border-white/5 py-6 text-center text-xs text-muted-foreground/60">
        {brandLabel}
        <AdminAccessTrigger />
      </footer>

      <PublishDialog open={publishOpen} onOpenChange={setPublishOpen} />
    </div>
  )
}

function TopBar({
  adminMode,
  tabs,
  activeTab,
  onTabChange,
  onPublish,
}: {
  adminMode: boolean
  tabs: MainTab[]
  activeTab: MainTab
  onTabChange: (tab: MainTab) => void
  onPublish: () => void
}) {
  const { exitAdminMode } = useAdminState()

  return (
    <header className="app-topbar">
      <div className="mx-auto flex h-12 w-full max-w-5xl items-center gap-2 px-3 sm:px-4">
        <div className="flex shrink-0 items-center gap-2">
          <BrandLogo
            size={22}
            className="[&>svg]:shrink-0 [&>span]:sr-only sm:max-w-[15rem] sm:[&>span]:not-sr-only sm:[&>span]:truncate"
          />
          {adminMode && (
            <span
              title="Command mode"
              aria-label="Command mode"
              className="h-2 w-2 rounded-full bg-primary shadow-[0_0_8px_2px_hsl(245_85%_66%/0.7)]"
            />
          )}
        </div>

        <nav className="scroll-strip min-w-0 flex-1 px-0.5" aria-label="Sections">
          {tabs.map((tab) => (
            <button
              key={tab}
              className="nav-pill"
              data-active={activeTab === tab}
              onClick={() => onTabChange(tab)}
            >
              {TAB_LABELS[tab]}
            </button>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-1">
          {adminMode ? (
            <>
              <button
                onClick={onPublish}
                title="Publish changes to S3"
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3 text-[13px] font-medium text-primary-foreground shadow-sm transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <CloudUpload className="h-4 w-4" />
                <span className="hidden sm:inline">Publish</span>
              </button>
              <button
                onClick={exitAdminMode}
                title="Exit command mode"
                aria-label="Exit command mode"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </>
          ) : (
            <LocalTimeToggle />
          )}
        </div>
      </div>
    </header>
  )
}

function LocalTimeToggle() {
  const [showLocalTime, setShowLocalTime] = useShowLocalTime()
  return (
    <button
      onClick={() => setShowLocalTime(!showLocalTime)}
      title={showLocalTime ? "Local time shown alongside server time" : "Server time only"}
      aria-pressed={showLocalTime}
      className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:text-foreground"
    >
      {showLocalTime ? <Eye aria-hidden="true" className="h-4 w-4" /> : <EyeOff aria-hidden="true" className="h-4 w-4" />}
      Local time
    </button>
  )
}

const MAX_RANGE_DAYS = 31

const toDateInputValue = (date: Date): string => formatInAppTimezone(date, "yyyy-MM-dd")

const fromDateInputValue = (value: string, endOfDay: boolean): Date | undefined => {
  const [year, month, day] = value.split("-").map(Number)
  if (!year || !month || !day) return undefined
  const parsed = getEndOfAppDay(new Date(Date.UTC(year, month - 1, day, 12)))
  return endOfDay ? parsed : getStartOfAppDay(parsed)
}

function AgendaView({
  adminMode,
  range,
  setRange,
  activeDay,
  setActiveDay,
}: {
  adminMode: boolean
  range: [Date, Date]
  setRange: (range: [Date, Date]) => void
  activeDay: string
  setActiveDay: (day: string) => void
}) {
  const [showLocalTime] = useShowLocalTime()
  const tabId = useId()

  const days = useMemo(() => {
    const result: { key: string; day: string; date: Date }[] = []
    let cursor = range[0]
    while (cursor <= range[1]) {
      result.push({
        key: formatInAppTimezone(cursor, "yyyy-MM-dd"),
        day: formatInAppTimezone(cursor, "EEEE").toLowerCase(),
        date: new Date(cursor),
      })
      cursor = addAppDays(cursor, 1)
    }
    return result
  }, [range])

  const changeRange = (nextRange: [Date, Date]) => {
    setRange(nextRange)
    if (activeDay < toDateInputValue(nextRange[0]) || activeDay > toDateInputValue(nextRange[1])) {
      setActiveDay(toDateInputValue(nextRange[0]))
    }
  }

  const pageRange = (delta: number) => {
    const span = days.length || 7
    changeRange([addAppDays(range[0], delta * span), addAppDays(range[1], delta * span)])
  }

  const resetToToday = () => {
    const today = getAppToday()
    setRange([today, addAppDays(today, 6)])
    setActiveDay(getAppTodayKey())
  }

  const todayKey = getAppTodayKey()
  const activeEntry = days.find((entry) => entry.key === activeDay) ?? days[0]
  const panelId = `${tabId}-panel`

  const handleTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number
    switch (event.key) {
      case "ArrowLeft":
        nextIndex = (index + days.length - 1) % days.length
        break
      case "ArrowRight":
        nextIndex = (index + 1) % days.length
        break
      case "Home":
        nextIndex = 0
        break
      case "End":
        nextIndex = days.length - 1
        break
      default:
        return
    }
    event.preventDefault()
    setActiveDay(days[nextIndex].key)
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus()
  }

  return (
    <div className="space-y-4">
      <div className="relative flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border bg-card/40">
            <button
              onClick={() => pageRange(-1)}
              aria-label="Previous period"
              title="Previous period"
              className="inline-flex h-8 w-8 items-center justify-center rounded-l-lg text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              onClick={resetToToday}
              className="border-x border-white/5 px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Today
            </button>
            <button
              onClick={() => pageRange(1)}
              aria-label="Next period"
              title="Next period"
              className="inline-flex h-8 w-8 items-center justify-center rounded-r-lg text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <CustomRangePicker range={range} onChange={changeRange} />
        </div>
        {adminMode && activeEntry && <AddEventButton date={activeEntry.date} />}
      </div>

      <div className="scroll-strip -mx-1 px-1" role="tablist" aria-label="Agenda days">
        {days.map(({ key, date }, index) => (
          <button
            key={key}
            id={`${tabId}-${key}`}
            role="tab"
            aria-selected={activeEntry?.key === key}
            aria-controls={panelId}
            aria-label={formatInAppTimezone(date, "EEEE, MMMM d, yyyy")}
            tabIndex={activeEntry?.key === key ? 0 : -1}
            className="day-chip"
            data-active={activeEntry?.key === key}
            data-today={key === todayKey}
            onClick={() => setActiveDay(key)}
            onKeyDown={(event) => handleTabKey(event, index)}
          >
            <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {formatInAppTimezone(date, "EEE")}
            </span>
            <span className="text-sm font-semibold leading-tight tabular-nums">
              {formatInAppTimezone(date, "d")}
              <span className="ml-0.5 text-[10px] font-medium text-muted-foreground">
                {formatInAppTimezone(date, "MMM")}
              </span>
            </span>
          </button>
        ))}
      </div>

      {activeEntry && (
        <section id={panelId} role="tabpanel" aria-labelledby={`${tabId}-${activeEntry.key}`} tabIndex={0}>
          <h2 className="section-title mb-3">
            {formatInAppTimezone(activeEntry.date, "EEEE, MMMM d, yyyy")}
          </h2>
          {adminMode ? (
            <DayAgenda
              day={activeEntry.day}
              date={activeEntry.date}
              showLocalTime={showLocalTime}
            />
          ) : (
            <ReadOnlyDayAgenda
              day={activeEntry.day}
              date={activeEntry.date}
              showLocalTime={showLocalTime}
            />
          )}
        </section>
      )}
    </div>
  )
}

function CustomRangePicker({
  range,
  onChange,
}: {
  range: [Date, Date]
  onChange: (range: [Date, Date]) => void
}) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const startRef = useRef<HTMLInputElement>(null)
  const pickerId = useId()
  const limitId = `${pickerId}-limit`
  const latestEnd = getEndOfAppDay(addAppDays(range[0], MAX_RANGE_DAYS - 1))

  useEffect(() => {
    if (!open) return
    startRef.current?.focus()
    const handlePointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener("pointerdown", handlePointerDown)
    return () => document.removeEventListener("pointerdown", handlePointerDown)
  }, [open])

  return (
    <div
      className="sm:relative"
      ref={containerRef}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false)
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault()
          event.stopPropagation()
          setOpen(false)
          triggerRef.current?.focus()
        }
      }}
    >
      <button
        ref={triggerRef}
        onClick={() => setOpen((current) => !current)}
        aria-label="Custom date range"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? pickerId : undefined}
        title={`Custom range: ${toDateInputValue(range[0])} to ${toDateInputValue(range[1])}`}
        data-active={open}
        className="inline-flex h-8 w-9 items-center justify-center rounded-lg border bg-card/40 text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[active=true]:border-primary/50 data-[active=true]:text-foreground"
      >
        <CalendarRange className="h-4 w-4" />
      </button>

      {open && (
        <div
          id={pickerId}
          role="dialog"
          aria-label="Custom date range"
          className="absolute left-0 top-full z-30 mt-2 w-full max-w-64 rounded-xl border bg-popover/95 p-3 shadow-xl backdrop-blur-xl sm:w-64"
        >
          <p className="section-label mb-1">Custom range</p>
          <p id={limitId} className="mb-2 text-xs text-muted-foreground">Choose up to {MAX_RANGE_DAYS} days, including both dates.</p>
          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">Start</span>
            <input
              ref={startRef}
              type="date"
              aria-describedby={limitId}
              value={toDateInputValue(range[0])}
              onChange={(event) => {
                const start = fromDateInputValue(event.target.value, false)
                if (!start) return
                const latestEnd = getEndOfAppDay(addAppDays(start, MAX_RANGE_DAYS - 1))
                const end = start > range[1]
                  ? addAppDays(start, 6)
                  : range[1] > latestEnd ? latestEnd : range[1]
                onChange([start, end])
              }}
              className="w-full rounded-lg border bg-transparent px-2 py-1.5 text-sm outline-none transition-colors focus:border-primary/60 [color-scheme:dark]"
            />
          </label>
          <label className="mt-2 block">
            <span className="mb-1 block text-xs text-muted-foreground">End</span>
            <input
              type="date"
              aria-describedby={limitId}
              min={toDateInputValue(range[0])}
              max={toDateInputValue(latestEnd)}
              value={toDateInputValue(range[1])}
              onChange={(event) => {
                const end = fromDateInputValue(event.target.value, true)
                if (!end) return
                const firstEnd = getEndOfAppDay(range[0])
                const boundedEnd = end < firstEnd ? firstEnd : end > latestEnd ? latestEnd : end
                onChange([range[0], boundedEnd])
              }}
              className="w-full rounded-lg border bg-transparent px-2 py-1.5 text-sm outline-none transition-colors focus:border-primary/60 [color-scheme:dark]"
            />
          </label>
        </div>
      )}
    </div>
  )
}
