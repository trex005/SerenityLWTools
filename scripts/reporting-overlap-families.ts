import type { ReportingFamily } from "./reporting-consolidation"

type Event = Record<string, any>
const flags = ["includeOnWebsite", "includeInBriefing", "remindTomorrow", "remindEndOfDay"] as const
const active = (event?: Event) => Boolean(event && !event.archived)
const copy = (event: Event) => structuredClone(event)
const unionFlags = (...events: (Event | undefined)[]) => Object.fromEntries(flags.map(key => [key, events.some(event => active(event) && event?.[key] === true)]))
const weekdays = (event?: Event): string[] => event?.recurrence?.daysOfWeek ?? []
const rule = (id: string, weekdays: string[], changes: Event) => ({ id, when: "weekday", weekdays, action: "change", changes })
function finish(base: Event, rules: Event[], members: (Event | undefined)[]) {
  // Keep authored exceptions after generated defaults so date-specific edits retain precedence.
  base.exceptions = [...rules, ...members.flatMap(event => copy(event?.exceptions ?? []))]
  return base
}

const glitter = "fe4d455d-6f36-45b2-92c2-24c32521473f"
const glitterFirst = "6e7e34c6-751b-4ab6-8835-07550612f5a9"
const glitterFinal = "a977dd2f-9247-4c5b-bab1-5956e0a8e974"
const bounty = "226d3b1b-ce75-444f-ac11-5ee3fe3af4b4"
const bountyFinal = "92893585-69e4-4b01-bb25-2f4ede6ae5b5"
const halloween = "be913f10-2c14-4b73-a272-4c77ab0d617c"
const halloweenFirst = "878e222f-ae36-4616-9f73-2bb31948fad2"
const canyon = "f948a0fc-4ef5-4ba0-8458-8612c29a4537"
const canyonDeadline = "183e0c1e-249f-47f6-8324-b155e4efb389"
const canyonMonday = "1285d867-8664-424e-925c-3ef8afbbf0fd"

export const overlapFamilies: ReportingFamily[] = [
  {
    name: "Glittering Market", baseId: glitter, memberIds: [glitterFirst, glitterFinal],
    merge(events) {
      const normal = events[glitter], first = events[glitterFirst], final = events[glitterFinal]
      if (!normal) return undefined
      const base = copy(normal), rules: Event[] = []
      base.archived = ![normal, first, final].some(active)
      base.automation = { type: "hot-deal", event: "glitteringMarket", variant: "event" }
      base.recurrence.daysOfWeek = ["tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
      delete base.days
      Object.assign(base, unionFlags(normal))
      rules.push(rule("reporting-glitter-first", ["tuesday"], {
        ...unionFlags(normal, first), ...(active(first) ? { tomorrowTitle: first.title } : {}),
      }))
      if (active(final)) rules.push(rule("reporting-glitter-final", ["sunday"], { title: final.title, ...unionFlags(normal, final) }))
      else rules.push({ id: "reporting-glitter-no-final", when: "weekday", weekdays: ["sunday"], action: "cancel" })
      if (!active(normal)) rules.push({ id: "reporting-glitter-no-normal", when: "weekday", weekdays: ["tuesday", "wednesday", "thursday", "friday", "saturday"], action: "cancel" })
      return finish(base, rules, [normal, first, final])
    },
  },
  {
    name: "Bounty Hunter", baseId: bounty, memberIds: [bountyFinal],
    merge(events) {
      const normal = events[bounty], final = events[bountyFinal]
      if (!normal) return undefined
      const base = copy(normal), rules: Event[] = []
      if (active(final)) {
        base.archived = false
        rules.push(rule("reporting-bounty-final", ["sunday"], { ...unionFlags(normal, final), endOfDayTitle: final.title }))
      }
      return finish(base, rules, [normal, final])
    },
  },
  {
    name: "Halloween Check-in", baseId: halloween, memberIds: [halloweenFirst],
    merge(events) {
      const normal = events[halloween], first = events[halloweenFirst]
      if (!normal) return undefined
      const base = copy(normal), rules: Event[] = []
      if (active(first)) rules.push({ id: "reporting-halloween-first", when: "first", action: "change", changes: { ...unionFlags(normal, first), tomorrowTitle: first.title } })
      return finish(base, rules, [normal, first])
    },
  },
  {
    name: "Canyon registration", baseId: canyon, memberIds: [canyonDeadline, canyonMonday],
    merge(events) {
      const sunday = events[canyon], deadline = events[canyonDeadline], monday = events[canyonMonday]
      if (!sunday) return undefined
      const base = copy(sunday), rules: Event[] = []
      const live = [sunday, deadline, monday].filter(active) as Event[]
      base.archived = live.length === 0
      base.recurrence.daysOfWeek = [...new Set(live.flatMap(weekdays))]
      delete base.days
      if (active(deadline) || active(monday)) rules.push(rule("reporting-canyon-monday", ["monday"], {
        title: active(deadline) ? deadline.title : monday.title,
        description: (active(deadline) ? deadline.description : monday.description) ?? "",
        ...unionFlags(deadline, monday),
      }))
      return finish(base, rules, [sunday, deadline, monday])
    },
  },
]
