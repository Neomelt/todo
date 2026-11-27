# 年度目标与看板卡片进度自动联动设计方案

> 目标仓库：`/home/neomelt/todo`（分支 `feat/goal-progress-link`）  
> 关联 Issue：NEOM-9 / NEOM-10

---

## 1. 数据结构

### 1.1 目标条目格式（混合数组，零迁移 + 惰性升级）

现有年度目标存于 `doc.extras.yearGoals`（当前为 `string[]`，见 `core/board.mjs:125-130`、`demo/sample.js:125`）。

本方案将 `doc.extras.yearGoals` 扩展为兼容联合数组 `(string | LinkedGoal)[]`：

```js
// 未绑定目标（保持纯字符串，与现状字节级一致）
"跑一次半马"

// 绑定卡片的目标
{
  text: "今年读完 10 本书", // 非空字符串（trim）
  group: "g_abc123",       // 绑定卡片的稳定 id（doc.groups[].id）
  target: 10               // 目标总数，正整数（>= 1）
}
```

### 1.2 选型理由：零迁移 + 惰性升级

| 方案 | 说明 | 评价 |
| --- | --- | --- |
| **零迁移 + 惰性升级（推荐）** | 未绑定目标继续存 `string`；仅当用户绑定卡片并设置目标数时存对象；解绑时退回 `string` | 老 `todo.db`、历史 JSON 导出、现有 `test/store.test.mjs` 的 `roundTrip` 断言 100% 无损兼容；遵循仓库 "absent stays absent"（`core/store.mjs:44`）风格 |
| 全量迁移为对象数组 | `normalize()` 强制把所有 `string` 转为 `{ text }` | 破坏 `test/store.test.mjs` 既有快照等值断言，且让纯文本目标多出冗余包裹 |

---

## 2. 兼容策略

| 模块 / 路径 | 影响分析 | 处理方式 |
| --- | --- | --- |
| `todo.db`（`core/store.mjs`） | `extras` 整体作为 JSON 存在 `meta` 表（`key = "extras"`，`core/store.mjs:41,65,90`） | **无需改表结构，无需新增 `MIGRATIONS`**，`PRAGMA user_version` 保持 1 |
| `data.mjs` 导入/导出 | `export` 直接输出 `load()` JSON；`import` 经 `replaceAll()` → `normalize()` | 新旧 JSON 均直接可导入导出；`core/schema.mjs` 的 `normalize()` 对 `extras.yearGoals` 做容错清洗，保留合法 `string` 与 `LinkedGoal` |
| `core/report.mjs`（`toMarkdown`） | 现状行 60 为 ``- ${g}``，遇到对象会输出 `- [object Object]` | 改为通过派生函数渲染：未绑定输出 `- ${text}`；已绑定输出 `- ${text}（${done}/${target}）`；卡片已删输出 `- ${text}（绑定卡片已删除）`；`summary()` 不含年度目标，不受影响 |
| 卡片重命名 / 移动分区 | `updateGroup` / `updateSection` 不改变 `g.id` | 因绑定 `g.id`，重命名或换分区后自动生效；UI 通过 `cardPath(doc, g)` 实时解析最新名称 |
| 卡片被删除（`deleteGroup` / `deleteSection`） | 目标里的 `group` 指向不存在的 `g.id` | **保留年度目标本身不级联删除**；读时检测到 `groupOf(doc, g.group)` 缺失，UI 弱提示「卡片已删」，下次编辑保存自动清理 `group`/`target` 退回纯文本 |

---

## 3. 进度计算与统计口径

### 3.1 计算方式：派生计算（推荐）

采用**读时派生计算**，不落盘计数。理由：
1. **单一事实源**：`GET /api/todo` 下发完整 `doc`（含全量 `doc.items`），前后端与 `core/report.mjs` 均直接持有全量条目，遍历 `doc.items` 成本可忽略。
2. **零一致性漂移**：勾选 `done`、取消回退、改 `dropped`、删除条目、跨卡片移动（`moveToGroup`）、`data.mjs import`、Canvas 同步等所有路径自动保持一致，无需维护冗余计数器。
3. **契合现有架构**：与 `web/lib/done.js`、`web/lib/repeat.js`、`web/components/Overview.js` 的纯函数派生风格一致。

### 3.2 Done 区折叠 / 归档条目统计口径

- **现状核实**：本仓库没有独立的归档表或归档状态。`theme.closedMode`（`none` / `recent` / `all`）、`theme.recentDays`（`1` / `3` / `7`）、卡片底部「之前还做完了 N 条」折叠行（`web/components/Group.js:111,124`）以及 `DoneBlock` 均为纯前端展示过滤，数据层全部保留在 `doc.items` 中且 `status === "done"`。
- **统计规则**：统计满足 `i.group === goal.group && i.status === "done"` 的所有条目数量：
  - **计入**：全部 `status === "done"` 条目，**包含**在 `closedMode: "none" / "recent"` 下被折叠或隐藏的较早完成项。
  - **不计入**：
    - `status === "dropped"`（「不做了」）；
    - 重复打卡项（`i.repeat?.days?.length`）：按 `core/items.mjs:107` 语义，重复项永不进入 `status === "done"`，天然排除。

---

## 4. API 与编辑操作

**无需新增 HTTP 路由或改动 `core/edits.mjs` / `server/routes.mjs` / `web/lib/api.js` / `demo/backend.js`**，直接复用现有 `PATCH /api/extras`（`core/edits.mjs:34`）与 `act.extras(patch, opts)`（`web/lib/api.js:53`），Demo 站点自动同步支持。

| 文件 | 变更类型 | 函数签名与职责 |
| --- | --- | --- |
| `web/lib/goals.js` | **新增**（前后端共用，无 Node 依赖） | `normalizeGoal(entry) => string \| { text: string, group: string, target: number } \| null`<br>统一清洗单条目标；空文本返回 `null`；无有效绑定返回纯 `string`。<br><br>`goalProgress(doc, entry) => { text, linked, groupId, groupMissing, done, target, complete }`<br>派生计算绑定状态、卡片是否存在、当前 `done` 数与是否达标（`done >= target`）。 |
| `core/board.mjs` | 修改 `patchExtras(doc, b)`（L125-130） | 接收 `b.yearGoals` 数组（元素可为 `string` 或 `{ text, group?, target? }`）；校验：<br>1) 跳过空文本条目；<br>2) 若提供非空 `group`，必须满足 `target` 为正整数（`Number.isInteger(t) && t >= 1`），否则抛 `invalid("目标数要是大于 0 的整数")`；<br>3) 若提供非空 `group` 且不在 `doc.groups` 中，抛 `invalid(\`没有这个分组：${group}\`)`；<br>4) 未绑定或清空 `group` 时写回纯 `string`。 |
| `core/schema.mjs` | 修改 `normalize(doc)`（L55） | 若 `Array.isArray(doc.extras?.yearGoals)`，用 `normalizeGoal` 容错清洗（不校验 `group` 是否存在，以免导入/删卡后旧数据加载失败）。 |
| `core/report.mjs` | 修改 `toMarkdown(doc)`（L58-62） | 使用 `goalProgress(doc, g)` 格式化年度目标 Markdown 列表。 |
| `lib.mjs` | 修改导出 | 新增 `export { normalizeGoal, goalProgress } from "./web/lib/goals.js";` 供单测与 CLI 复用。 |

---

## 5. UI 交互与样式（零依赖 / 极简中文）

### 5.1 展示态（`web/components/Goals.js` + `web/styles.css`）

- 保留 `<ul class="goals">` 结构：
  - 未绑定目标：与现状一致，`<${Md} text=${p.text} />`。
  - 已绑定目标：行内展示目标文本与进度徽章：
    ```html
    <li class="goal-item">
      <span class="goal-text"><Md text=${p.text} /></span>
      <span class="goal-prog mono">3/10</span>
    </li>
    ```
  - 达标态（`done >= target`）：进度徽章加 `.done` 类（例如显示 `✓ 10/10`，不截断超额如 `12/10`）。
  - 失效态（`p.groupMissing`）：显示弱提示 `<span class="goal-prog missing">卡片已删</span>`。
- **字体约束（重要）**：`dev/test-board.mjs:60-70` 强制检查所有含中文文本的节点不得落入 `monospace` 字体栈。因此 `.mono` 类**只能**加在纯数字进度 `3/10` 上，中文提示（如「卡片已删」）使用正文字体。

### 5.2 编辑态（`GoalsForm` in `web/components/Goals.js`）

沿用「布局编辑模式 → 点击 `✎ 改年度目标`」入口，将原单一大 `<AutoText>` 改为逐行结构化编辑：

- 顶部：标题输入框（`yearGoalsTitle`，`placeholder="标题"`）；
- 中间：目标行列表（每行 1 条）：
  1. 目标内容：`<input class="input" placeholder="目标内容" />`；
  2. 绑定卡片：`<select class="input">`（首项 `不绑定卡片`，其余使用现有 `allCards(doc)` + `cardPath(doc, g)`，与 `Item.js:140` 一致；若原绑定卡片已删，回退选中 `不绑定卡片` 并附弱提示）；
  3. 目标数：`<input class="input goal-target" type="number" min="1" step="1" placeholder="目标数" />`（仅当选择了卡片时显示，初次选中卡片默认预填 `10`）；
  4. 行操作：删除按钮 `✕`（可按需加 `↑`/`↓` 排序）。
- 底部：`＋ 添加目标`（`.addlink`）+ 现有 `<FormActions onSave=${save} />`。
- 移动端（`<= 640px`）：单行自动折为两行（上行目标内容，下行卡片选择 + 目标数）。

---

## 6. 验收测试清单

### 6.1 单元测试（`npm test` → `test/goals.test.mjs`）

| 编号 | 场景 | 预期结果 |
| --- | --- | --- |
| U1 | 旧数据加载与 SQLite round-trip | 含纯 `string[]` 的旧 doc 经 `normalize()` / `openStore()` 读写后结构完全不变 |
| U2 | `patchExtras` 混合保存与校验 | 支持同时存纯文本与 `{ text, group, target }`；清空 `group` 退回 `string`；`target <= 0` / 非整数 / 不存在的 `group` 抛 400 |
| U3 | 勾选完成 +1 / 取消回退 | 绑定卡片内条目 `todo → done` 后 `goalProgress().done` +1；`done → todo` 回退 -1 |
| U4 | 删除条目与跨卡移动 | 删除 `done` 条目进度 -1；`moveToGroup` 将 `done` 条目移入/移出绑定卡片，进度同步增减 |
| U5 | 折叠/较早 Done 项与排除项 | `doneAt` 为 30 天前的 `done` 条目计入进度；`dropped` 条目与 `repeat` 打卡条目不计入 |
| U6 | 卡片重命名与删除 | `updateGroup` 改名后绑定与进度不变；`deleteGroup({ force: true })` 后目标保留且 `groupMissing === true` |
| U7 | Markdown 与 JSON 导入导出 | `toMarkdown(doc)` 输出 `- 读完 10 本书（3/10）`（无 `[object Object]`）；`replaceAll()` / `load()` 往返无损 |

### 6.2 浏览器集成测试（`npm run test:browser` → `dev/test-board.mjs`）

| 编号 | 场景 | 预期结果 |
| --- | --- | --- |
| B1 | 编辑绑定并验证折叠 Done 项计入 | 开启布局编辑 → 打开 `✎ 改年度目标` → 新增目标绑定测试卡 `g-fx`（fixture 含 2 条今日 done + 3 条 10-12 天前折叠 done），设目标数 `10` → 保存后页面显示 `5/10` |
| B2 | 勾选完成实时 +1 | 点击 `fx-o1` 改为 `done` → 年度目标进度实时更新为 `6/10` |
| B3 | 取消完成自动回退 | 将 `fx-o1` 改回 `todo` → 进度回退为 `5/10` |
| B4 | 删除已完成条目 | 删除一条 `done` 条目 → 进度更新为 `4/10` |
| B5 | 字体与无报错回归 | 既有 `cjkFonts()` 断言与页面零 console/pageerror 检查全部通过 |

---

## 7. 待用户拍板（口径确认）

1. **已完成项是否按自然年过滤？**
   - **推荐（A）**：统计绑定卡片下**全部** `status === "done"` 条目（不按 `doneAt` 年份过滤），所见即所得；跨年另建新卡片即可。
   - 备选（B）：仅统计 `doneAt` 落在当前自然年的完成项。
2. **绑定卡片被删除时的行为？**
   - **推荐（A）**：保留年度目标，展示态弱提示「卡片已删」，下次编辑保存时自动解绑退回纯文本。
   - 备选（B）：删除卡片时服务端直接将该目标解绑为纯文本（不显示「卡片已删」）。
3. **进度展示样式与超额行为？**
   - **推荐（A）**：极简数字徽章 `3/10`，达标后显示 `✓ 10/10`，超额如实显示 `12/10`（不加额外进度条）。
   - 备选（B）：在 `3/10` 旁增加一条极细进度条。

---

## 8. 建议拆单（按用户可见行为切片，零文件写冲突）

| Stage | 子 Issue 切片 | 负责角色 | 改动文件（互不重叠） | 验收命令 |
| --- | --- | --- | --- | --- |
| **Stage 1** | **数据层、兼容策略与导出**：实现目标绑定结构、派生进度计算、旧数据兼容、Markdown 导出及完整单测 | Dev-QA | `web/lib/goals.js`（新增）、`core/board.mjs`、`core/schema.mjs`、`core/report.mjs`、`lib.mjs`、`test/goals.test.mjs`（新增） | `npm test` |
| **Stage 2** | **年度目标联动 UI 与交互验收**：改造 `Goals.js` 编辑/展示与样式，接入实时进度联动，补齐浏览器 E2E 用例 | Dev-QA | `web/components/Goals.js`、`web/styles.css`、`dev/test-board.mjs` | `npm test && npm run test:browser` |
