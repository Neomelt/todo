import { html, useState } from "../vendor/preact-htm.js";
import { useBoard } from "./ctx.js";
import { Block, Md, FormActions, useForm } from "./ui.js";
import { allCards, cardPath } from "../lib/model.js";
import { goalProgress, normalizeGoal } from "../lib/goals.js";

// Yearly goals, one per line; editable during layout editing (the title is the big heading on the left)
export function Goals() {
  const { doc, ui, setUi } = useBoard();
  const goals = doc.extras?.yearGoals ?? [];
  if (!goals.length && !ui.editMode) return null;
  const title = doc.extras?.yearGoalsTitle?.trim() || "年度目标";
  if (ui.editing === "goals") return html`<${Block} id="b-goals" title=${title}><${GoalsForm} /><//>`;
  return html`<${Block} id="b-goals" title=${title}>
    <div class="card">
      ${goals.length ? html`<ul class="goals">${goals.map((x, i) => {
        const p = goalProgress(doc, x);
        return html`<li key=${i}><${Md} text=${p.text} />${p.linked ? html` <span class=${`goal-prog ${p.complete ? "complete" : ""} ${p.groupMissing ? "missing" : "mono"}`}>${p.groupMissing ? "卡片已删" : `${p.complete ? "✓ " : ""}${p.done}/${p.target}`}</span>` : null}</li>`;
      })}</ul>` : html`<div class="none" style="padding:0">还没有写。</div>`}
      ${ui.editMode ? html`<div class="add"><button class="addlink" onClick=${() => setUi({ editing: "goals" })}>✎ 改年度目标</button></div>` : null}
    </div>
  <//>`;
}

function GoalsForm() {
  const { doc, act } = useBoard();
  const { f, bind } = useForm({ title: doc.extras?.yearGoalsTitle ?? "" });
  const [rows, setRows] = useState((doc.extras?.yearGoals ?? []).map((entry, i) => {
    const goal = normalizeGoal(entry);
    const linked = typeof goal === "object";
    const missing = linked && !allCards(doc).some((card) => card.id === goal.group);
    return { id: i, original: goal, text: linked ? goal.text : goal ?? "", group: linked && !missing ? goal.group : "", target: linked ? goal.target : 10, missing };
  }));
  const update = (id, patch) => setRows((current) => current.map((row) => row.id === id ? { ...row, ...patch } : row));
  const goalTarget = (value) => {
    const target = Number(value);
    return Number.isInteger(target) && target > 0 ? target : 10;
  };
  const save = () => act.extras({
    yearGoalsTitle: f.title.trim(),
    yearGoals: rows.map((row) => row.group
      ? { text: row.text, group: row.group, target: goalTarget(row.target) }
      : typeof row.original === "string" && row.text === row.original ? row.original : row.text),
  }, { close: true });
  return html`<div class="card form">
    <input class="input" ...${bind("title")} placeholder="标题" />
    <div class="goal-rows">
      ${rows.map((row) => html`<div class="goal-row" key=${row.id}>
        <input class="input goal-text" value=${row.text} onInput=${(e) => update(row.id, { text: e.target.value })} placeholder="目标内容" />
        <div class="goal-bind">
          <select class="input goal-card" aria-label="绑定卡片" value=${row.group} onChange=${(e) => update(row.id, { group: e.target.value, missing: false, target: row.group ? row.target : 10 })}>
            <option value="">不绑定卡片</option>
            ${allCards(doc).map((card) => html`<option key=${card.id} value=${card.id}>${cardPath(doc, card)}</option>`)}
          </select>
          ${row.group ? html`<input class="input goal-target" aria-label="目标数" type="number" min="1" step="1" value=${row.target} onInput=${(e) => update(row.id, { target: e.target.value })} placeholder="目标数" />` : null}
        </div>
        ${row.missing ? html`<span class="goal-missing">原绑定卡片已删，保存后将取消绑定</span>` : null}
        <button class="goal-remove" title="删除目标" aria-label="删除目标" onClick=${() => setRows((current) => current.filter((item) => item.id !== row.id))}>✕</button>
      </div>`)}
    </div>
    <button class="addlink goal-add" onClick=${() => setRows((current) => [...current, { id: Math.max(0, ...current.map((row) => row.id)) + 1, original: null, text: "", group: "", target: 10, missing: false }])}>＋ 添加目标</button>
    <${FormActions} onSave=${save} />
  </div>`;
}
