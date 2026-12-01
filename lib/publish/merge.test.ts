import { test } from "node:test"
import assert from "node:assert/strict"
import { mergePublish } from "./merge"

test("independent fields of the same event merge and retain remote events", () => {
  const base = { operations: [{ kind: "owned", event: { id: "a", title: "old", time: "10" } }] }
  const draft = { operations: [{ kind: "owned", event: { id: "a", title: "new", time: "10" } }] }
  const remote = { operations: [{ kind: "owned", event: { id: "a", title: "old", time: "11" } }, { kind: "delete", id: "b" }] }
  assert.deepEqual(mergePublish(base, draft, remote, () => { throw Error("Unexpected conflict") }), {
    operations: [{ kind: "owned", event: { id: "a", title: "new", time: "11" } }, { kind: "delete", id: "b" }],
  })
})

test("conflicting edits require a choice and support either value", () => {
  assert.deepEqual(mergePublish({ title: "a" }, { title: "b" }, { title: "c" }, () => true), { title: "b" })
  assert.deepEqual(mergePublish({ title: "a" }, { title: "b" }, { title: "c" }, () => false), { title: "c" })
})

test("delete versus edit conflicts, while an unchanged stale draft preserves deletion", () => {
  const base = { tips: [{ id: "a", content: "old" }] }
  assert.deepEqual(mergePublish(base, base, { tips: [] }, () => true), { tips: [] })
  const draft = { tips: [{ id: "a", content: "edited" }] }
  assert.deepEqual(mergePublish(base, draft, { tips: [] }, () => false), { tips: [] })
})
