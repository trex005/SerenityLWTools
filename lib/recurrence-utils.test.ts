import { strict as assert } from "node:assert"
import { test } from "node:test"
import { recurrenceDateKeyToOffset, resolveRecurrenceDate } from "./recurrence-utils"
import { formatInAppTimezone } from "./date-utils"

test("resolveRecurrenceDate: offset 0 returns the tag startDate itself", () => {
  const tagConfig = { tags: { s4: { startDate: "2026-01-01" } } }
  const result = resolveRecurrenceDate("s4", 0, tagConfig)
  assert.equal(formatInAppTimezone(result, "yyyy-MM-dd"), "2026-01-01")
})

test("resolveRecurrenceDate: positive offset adds days", () => {
  const tagConfig = { tags: { s4: { startDate: "2026-01-01" } } }
  const result = resolveRecurrenceDate("s4", 5, tagConfig)
  assert.equal(formatInAppTimezone(result, "yyyy-MM-dd"), "2026-01-06")
})

test("recurrence start and end dates retain their app calendar days in other browser timezones", () => {
  const previousTimezone = process.env.TZ
  try {
    for (const timezone of ["UTC", "Asia/Tokyo", "America/New_York"]) {
      process.env.TZ = timezone
      const tagConfig = { tags: { s4: { startDate: "2026-11-01" } } }
      const startOffset = recurrenceDateKeyToOffset("2026-10-31", "s4", tagConfig)
      const endOffset = recurrenceDateKeyToOffset("2026-11-03", "s4", tagConfig)
      assert.equal(startOffset, -1)
      assert.equal(endOffset, 2)
      assert.equal(resolveRecurrenceDate("s4", startOffset, tagConfig).toISOString(), "2026-10-31T02:00:00.000Z")
      assert.equal(resolveRecurrenceDate("s4", endOffset, tagConfig).toISOString(), "2026-11-03T02:00:00.000Z")
    }
  } finally {
    if (previousTimezone === undefined) delete process.env.TZ
    else process.env.TZ = previousTimezone
  }
})

test("resolveRecurrenceDate: uses overridden startDate when child tag overrides ancestor", () => {
  const tagConfig = { tags: { s4: { startDate: "2024-10-10" } } }
  const result = resolveRecurrenceDate("s4", 5, tagConfig)
  assert.equal(formatInAppTimezone(result, "yyyy-MM-dd"), "2024-10-15")
})

test("resolveRecurrenceDate: throws when tag not in tagConfig", () => {
  const tagConfig = { tags: {} }
  assert.throws(
    () => resolveRecurrenceDate("missing", 5, tagConfig),
    /No startDate found for tag/
  )
})

import { shouldShowRecurringEvent, formatRecurrence } from "./recurrence-utils"

test("formatRecurrence labels month-end events", () => {
  assert.equal(formatRecurrence({ recurrence: { type: "month_end" } }), "Last day of every month")
})

const tagConfig = { tags: { s4: { startDate: "2026-01-01" } } }

test("shouldShowRecurringEvent: shows on offset day with daily recurrence", () => {
  const event = {
    recurrence: {
      type: "days",
      startTag: "s4",
      startOffset: 0,
      onPeriods: 1,
      offPeriods: 0,
      daysOfWeek: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
    },
  }
  // 2026-01-01 is a Thursday — should show on that date
  const date = new Date("2026-01-01T12:00:00Z")
  assert.equal(shouldShowRecurringEvent(event, date, false, tagConfig), true)
})

test("shouldShowRecurringEvent: hides before offset start day", () => {
  const event = {
    recurrence: {
      type: "days",
      startTag: "s4",
      startOffset: 5,
      onPeriods: 1,
      offPeriods: 0,
      daysOfWeek: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
    },
  }
  // 2026-01-01 is before offset 5 (2026-01-06)
  const date = new Date("2026-01-01T12:00:00Z")
  assert.equal(shouldShowRecurringEvent(event, date, false, tagConfig), false)
})

test("formatRecurrence: returns human label for daily event", () => {
  const event = {
    recurrence: {
      type: "days",
      startTag: "s4",
      startOffset: 0,
      onPeriods: 1,
      offPeriods: 0,
      daysOfWeek: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
    },
  }
  assert.equal(formatRecurrence(event, tagConfig), "Daily")
})
