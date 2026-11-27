import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyPatch, deleteItem, moveToGroup } from "../core/items.mjs";
import { deleteGroup, patchExtras, updateGroup } from "../core/board.mjs";
import { normalize } from "../core/schema.mjs";
import { toMarkdown } from "../core/report.mjs";
import { openStore } from "../core/store.mjs";
import { goalProgress, normalizeGoal } from "../web/lib/goals.js";

const baseDoc = () => normalize({
  updatedAt: "2026-01-01T00:00:00.000Z",
  sections: [{ id: "s", title: "阅读" }],
  groups: [{ id: "g1", section: "s", title: "书单" }, { id: "g2", section: "s", title: "已读" }],
  items: [],
  extras: { yearGoals: ["旧目标"] },
});
const linked = { text: "读完 10 本书", group: "g1", target: 10 };

test("U1: legacy string goals remain unchanged through normalize and SQLite round-trip", () => {
  const doc = baseDoc();
  assert.deepEqual(doc.extras.yearGoals, ["旧目标"]);
  const dir = mkdtempSync(join(tmpdir(), "todo-goals-"));
  const store = openStore(dir);
  try {
    store.replaceAll(doc);
    assert.deepEqual(store.load().extras.yearGoals, ["旧目标"]);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("U2: patchExtras saves mixed goals, unbinds, and rejects invalid bindings", () => {
  const doc = baseDoc();
  patchExtras(doc, { yearGoals: ["纯文本", linked, { text: "取消绑定", group: "", target: 2 }] });
  assert.deepEqual(doc.extras.yearGoals, ["纯文本", linked, "取消绑定"]);
  assert.throws(() => patchExtras(doc, { yearGoals: [{ ...linked, target: 0 }] }), { code: 400 });
  assert.throws(() => patchExtras(doc, { yearGoals: [{ ...linked, target: 1.5 }] }), { code: 400 });
  assert.throws(() => patchExtras(doc, { yearGoals: [{ ...linked, group: "missing" }] }), { code: 400 });
});

test("U3: goal progress follows done and reopened status", () => {
  const doc = baseDoc();
  doc.items.push({ id: "a", group: "g1", title: "一本书", status: "todo" });
  applyPatch(doc.items[0], { status: "done" }, doc);
  assert.equal(goalProgress(doc, linked).done, 1);
  applyPatch(doc.items[0], { status: "todo" }, doc);
  assert.equal(goalProgress(doc, linked).done, 0);
});

test("U4: deleting and moving done items changes derived progress", () => {
  const doc = baseDoc();
  doc.items.push({ id: "a", group: "g1", title: "一本书", status: "done" });
  assert.equal(goalProgress(doc, linked).done, 1);
  moveToGroup(doc, doc.items[0], "g2");
  assert.equal(goalProgress(doc, linked).done, 0);
  moveToGroup(doc, doc.items[0], "g1");
  deleteItem(doc, "a");
  assert.equal(goalProgress(doc, linked).done, 0);
});

test("U5: old done items count; dropped and repeat check-ins do not", () => {
  const doc = baseDoc();
  doc.items.push(
    { id: "old", group: "g1", title: "早前完成", status: "done", doneAt: "2025-01-01T00:00:00.000Z" },
    { id: "dropped", group: "g1", title: "不做了", status: "dropped" },
    { id: "repeat", group: "g1", title: "打卡", status: "done", repeat: { days: [1] } },
  );
  assert.equal(goalProgress(doc, linked).done, 1);
});

test("U6: renaming keeps bindings; deleting a card retains a missing binding", () => {
  const doc = baseDoc();
  doc.extras.yearGoals = [linked];
  doc.items.push({ id: "a", group: "g1", title: "一本书", status: "done" });
  updateGroup(doc, "g1", { title: "待读" });
  assert.equal(goalProgress(doc, linked).done, 1);
  deleteGroup(doc, "g1", { force: true });
  assert.deepEqual(doc.extras.yearGoals, [linked]);
  assert.equal(goalProgress(doc, linked).groupMissing, true);
});

test("U7: malformed imported bindings degrade to text and Markdown / JSON stay compatible", () => {
  const doc = baseDoc();
  doc.extras.yearGoals = ["旧目标", linked, { text: "坏目标", group: "", target: -1 }, { text: "脏数据", group: "g1", target: 0 }];
  normalize(doc);
  assert.deepEqual(doc.extras.yearGoals, ["旧目标", linked, "坏目标", "脏数据"]);
  doc.items.push(
    { id: "a", group: "g1", title: "甲", status: "done" },
    { id: "b", group: "g1", title: "乙", status: "done" },
    { id: "c", group: "g1", title: "丙", status: "done" },
  );
  const markdown = toMarkdown(doc);
  assert.match(markdown, /- 读完 10 本书（3\/10）/);
  assert.doesNotMatch(markdown, /\[object Object\]/);
  assert.equal(normalizeGoal({ text: "失效", group: "gone", target: 2 }).group, "gone");
  assert.equal(goalProgress(doc, { text: "已删卡目标", group: "gone", target: 2 }).groupMissing, true);
  const dir = mkdtempSync(join(tmpdir(), "todo-goals-"));
  const store = openStore(dir);
  try {
    store.replaceAll(doc);
    assert.deepEqual(store.load().extras.yearGoals, doc.extras.yearGoals);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
