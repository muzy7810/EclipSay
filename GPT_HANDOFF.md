# EclipSay V0.2 GPT 交接说明

> 2026-11-02：当前接手入口为 [AGENT_HANDOFF.md](AGENT_HANDOFF.md) 与 docs/r1/G6_STATE.md；下述旧路径、分支和状态仅为历史资料。

> 2026-10-15：以下为历史交接内容。当前产品范围和进度请优先阅读 [CURRENT_STATUS.md](./CURRENT_STATUS.md)，不要据此将 IELTS 视为尚未实现。

更新时间：2026-09-23  
项目根目录：`C:\Users\老猫\Documents\Codex\2026-09-16\referenced-chatgpt-conversation-this-is-an\web`  
当前分支：`codex/v0.2`  
最近提交：`49fe3a0 feat: refine v0.2 feedback and mode architecture`

## 0. 接手前必须知道

1. 当前工作区有未提交改动，不要把工作区恢复到最近提交。
2. 不要推送 GitHub，不要部署 `eclipsay.zaneclipse.com`，除非用户明确要求。
3. 不要删除或提交以下长期未跟踪文件，除非用户明确说明：
   - `AGENTS.md`
   - `CLAUDE.md`
   - `ECLIPSAY_PRODUCT_TECH_GUIDE.md`
4. `GPT_HANDOFF.md` 是本交接文档。
5. 不要修改评分分数、评分维度数量或已有业务逻辑，除非任务明确要求。

## 1. 本地运行

标准 Next.js 开发服务使用 `3000` 端口：

```powershell
.\node_modules\.bin\next.cmd dev -p 3000
```

当前本地地址：

```text
http://localhost:3000
```

项目自身的 Vinext 开发脚本使用 `5173`：

```powershell
node scripts/run-framework.mjs dev
```

环境和密钥位于 `.env.local`，不要读取后把密钥写进日志、文档或回复中。

## 2. 当前产品结构

首页已重构为：

```text
基础训练
  即兴表达（中文 / English）
  概念解释（中文 / English）

专项训练
  模拟面试（中文 / English，available）
  模拟演讲（中文 / English，coming soon）
  雅思口语（English，设置入口 available；正式训练待后续实现）
  论文答辩（中文，coming soon）
```

内部 mode：

```ts
"impromptu" | "concept" | "defense"
```

计划中的专项 mode：

```ts
"speech" | "ielts" | "thesis_defense"
```

注意：`defense` 是历史内部 ID，实际代表「模拟面试」，不要与未来的 `thesis_defense` 混淆。

## 3. 当前语言架构

`PracticeSession` 已有两个字段：

```ts
trainingLanguage: Language;
language: Language; // 兼容旧 session
```

新代码应使用 `trainingLanguage`。旧 session 读取顺序：

```text
trainingLanguage
  ?? language
  ?? mode.defaultTrainingLanguage
```

当前 mode 支持语言：

```text
impromptu: zh / en
concept: zh / en
defense: zh / en
speech: zh / en
ielts: en
thesis_defense: zh
```

首页负责选择训练语言；进入训练后，题目、参考框架、STT、追问和结果页原始内容应保持训练语言。UI 文案策略在下面有一项未修正的待办。

## 4. 当前未提交改动

当前有未提交修改，主要包含：

```text
app/api/question/route.ts
app/api/scoring/route.ts
app/feedback/page.tsx
app/practice/page.tsx
hooks/use-speech-transcription.ts
lib/basic-training.ts
lib/i18n.ts
lib/practice-session.ts
lib/prompt-language.ts
lib/scoring/prompts/shared.ts
scripts/check-question-types.mjs
lib/frameworks/basic-english.ts  （新增）
```

不要用 `git reset --hard` 或 `git checkout --` 覆盖这些改动。

## 5. 已完成的功能

### 结果页

- 删除完整参考框架诊断 UI，后台 `frameworkDiagnosis` 数据仍保留。
- 结果主线已精简：
  - 总分 + 一句话点评 + 四维评分
  - 最需要改的一件事：问题 + 证据 + `nextStep`
  - 重练后的两次尝试对比
  - 查看本轮回答（默认折叠）
  - CTA
- 删除重复的框架建议，只保留一个核心 `nextStep`。
- 删除结果页左下角多余的训练说明文字。
- 支持同题同框架重练和两次尝试对比。

### 英文基础训练

- 新增英文 41 个短主题池。
- 英文即兴不再生成完整问句，改为短主题。
- 英文即兴只使用一个英文参考框架，不再走题型和备选框架展示。
- 英文概念解释使用英文术语和英文参考框架。
- 新增 `lib/frameworks/basic-english.ts`，包含基础即兴和基础概念所需的英文框架文案。
- 英文 evidence 和原话引用要求保持英文原样，不得翻译。

### 评分 Prompt

- `mainIssueEvidence`、维度 evidence 和框架 evidence 都要求引用用户原话。
- 引用用户原话时必须保持原语言，不得翻译、改写或概括。
- 结果页和练习页已可跟随 `trainingLanguage` 使用英文 UI。
## 6. 当前最重要的未修正问题

用户刚明确指出，前一版把结果页固定标题和点评小标题改成英文，不符合预期。

正确方向应是：

- 结果页固定 UI 标题、字段名、按钮文字保留中文。
- AI 点评/小标题的显示语言策略需按用户最终确认处理。
- 英文训练中，用户原文、题目、追问、回答和 evidence 引用保持英文原文。
- 不要翻译成中文。
- 当前代码已经把练习页/结果页 UI 和 `feedbackLanguage` 跟随 `trainingLanguage`，需要先修正这一行为，再进行下一轮开发。

建议修正范围：

```text
app/feedback/page.tsx
app/practice/page.tsx
app/api/scoring/route.ts
lib/i18n.ts
```

不要直接继续开发新的专项模式，先完成这个语言显示修正并让用户验收。

## 7. 验证命令

TypeScript：

```powershell
.\node_modules\.bin\tsc.cmd --noEmit
```

构建：

```powershell
node scripts/run-framework.mjs build
```

已有回归：

```powershell
node scripts/check-question-types.mjs
node scripts/check-phase1-single-turn.mjs
node scripts/check-scoring-validation.mjs
node scripts/check-phase4-retry.mjs
```

已知注意点：

- 评分 API 连续高频调用可能触发 DeepSeek 限流。
- `next build` 后 `.next/types` 可能与 `tsc` 生成文件产生临时冲突；若出现，先清理 `.next/types` 和 `tsconfig.tsbuildinfo` 后再跑 `tsc`。
- 项目存在历史 ESLint 错误和 warning，不要把它当作本轮语言改动的回归。
- 当前没有账号、云历史记录和数据库业务流；session 主要保存在 `sessionStorage`。

## 8. 关键文件

- 首页：`app/page.tsx`
- 练习页：`app/practice/page.tsx`
- 结果页：`app/feedback/page.tsx`
- mode/session：`lib/practice-session.ts`
- 英文基础主题：`lib/basic-training.ts`
- 英文基础框架：`lib/frameworks/basic-english.ts`
- UI/训练语言文案：`lib/i18n.ts`
- 题目 API：`app/api/question/route.ts`
- 评分 API：`app/api/scoring/route.ts`
- 追问 API：`app/api/follow-up/route.ts`
- 腾讯云 ASR API：`app/api/transcription/route.ts`
- 语音识别 Hook：`hooks/use-speech-transcription.ts`
- 评分 Prompt：`lib/scoring/prompts/`
- 评分结构校验：`lib/scoring/schema.ts`

## 9. 推荐接手顺序

1. 先阅读本文件、`HANDOFF.md`、`package.json` 和当前 `git status`。
2. 不要恢复未提交改动。
3. 修复结果页固定标题/点评语言和英文原话证据的关系。
4. 完整测试中文和英文训练链路。
5. 用户确认后再提交 checkpoint。
6. 最后才进入 Phase 7 专项场景架构预留。

## 10. 禁止事项

- 不推送 GitHub。
- 不部署 `eclipsay.zaneclipse.com`。
- 不修改现有分数、评分维度或核心训练流程。
- 不删除后台 `frameworkDiagnosis` 数据。
- 不翻译用户原始 transcript、题目、回答或追问。
- 不把 `defense` 误认为 `thesis_defense`。
## 11. 可直接发给 GPT 的启动提示

```text
你是接手 EclipSay V0.2 的开发 Agent。项目根目录是：
C:\Users\老猫\Documents\Codex\2026-09-16\referenced-chatgpt-conversation-this-is-an\web

请先阅读 GPT_HANDOFF.md、package.json 和当前 git status。当前工作区包含未提交改动，严禁 reset/checkout 覆盖。不要推送 GitHub、不要部署线上站点。

先处理当前最重要的问题：结果页固定标题和点评小标题要保留中文；英文训练中的用户原文、题目、回答和 evidence 引用必须保持英文原文，不得翻译。修复后运行 tsc、build 和现有回归脚本，再向用户汇报，不要自动进入下一阶段。
```

## 12. IELTS Speaking Phase 1 记录（2026-09-23）

IELTS Phase 0 审计和 Phase 1 状态记录在 [IELTS_PHASE0_AUDIT.md](./IELTS_PHASE0_AUDIT.md)。用户随后于 2026-09-23 明确要求开始 Phase 1，先完成入口等基础功能。现在首页 IELTS 卡片已可进入 `/ielts/setup`，设置页支持 Part 1、Part 2、Part 3 和完整模拟的范围选择；版本化 IELTS session 已可保存和读取。题库、正式考试流程、追问及 IELTS 评分尚未实现。

工作区根目录：`C:\Users\老猫\Documents\Codex\2026-09-16\referenced-chatgpt-conversation-this-is-an\web`。

接手时先阅读 `GPT_HANDOFF.md`、`IELTS_PHASE0_AUDIT.md`、`package.json` 和最新 `git status`。当前工作区已有未提交改动，必须完整保留；不得 reset/checkout/clean、commit、push 或 deploy。Phase 1 本轮 TypeScript 检查通过，浏览器已确认入口、范围选择、保存及刷新后恢复。
