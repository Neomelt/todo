import { groupOf } from "./model.js";

export function normalizeGoal(entry) {
  if (typeof entry === "string") return entry.trim() ? entry : null;
  if (!entry || typeof entry !== "object" || typeof entry.text !== "string" || !entry.text.trim()) return null;

  const text = entry.text.trim();
  const group = typeof entry.group === "string" ? entry.group.trim() : "";
  if (!group || !Number.isInteger(entry.target) || entry.target < 1) return text;
  return { text, group, target: entry.target };
}

export function goalProgress(doc, entry) {
  const goal = normalizeGoal(entry);
  const linked = typeof goal === "object";
  const groupId = linked ? goal.group : null;
  const groupMissing = linked && !groupOf(doc, groupId);
  const done = linked && !groupMissing
    ? doc.items.filter((item) => item.group === groupId && item.status === "done" && !item.repeat?.days?.length).length
    : 0;
  const target = linked ? goal.target : null;
  return {
    text: linked ? goal.text : goal ?? "",
    linked,
    groupId,
    groupMissing,
    done,
    target,
    complete: linked && !groupMissing && done >= target,
  };
}
