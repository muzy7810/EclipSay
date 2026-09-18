# Changelog

## handoff-2026-09-18

项目当前交接版本。`origin/main` 与本地当前分支一致，线上地址：

https://speakup-mvp.muzy7810.chatgpt.site/

### 本轮累计完成

- 评分结果页重构：摘要优先、四维评分、优势空状态、完整对话、下一步建议。
- 第三模式由“模拟答辩”改为“模拟面试”，题库、主问题、追问、评分维度和 UI 文案同步更新；内部 identifier 继续使用 `defense`。
- 新增中文 / English 训练语言切换，训练内容跟随 `language`。
- 结果页不再提供点评语言切换，AI 反馈统一中文；用户原始英文回答、英文题目和英文追问原样保留。
- 概念解释主问题改为纯术语，题库拆分到 `lib/concept-bank.ts`；中英文每个难度各 30 个候选。
- 修复概念模式“换一个”时难度跳变问题：同一 session 保持当前难度。
- 修复概念模式追问阶段误显示“不限时查阅”说明的问题：追问阶段使用独立倒计时。
- 修复首页品牌文案在不同语言下的显示。

### 关键文件

- 首页：`app/page.tsx`
- 练习页：`app/practice/page.tsx`
- 结果页：`app/feedback/page.tsx`
- 模式/题库：`lib/practice-session.ts`
- 概念题库：`lib/concept-bank.ts`
- 文案资源：`lib/i18n.ts`
- Prompt 语言指令：`lib/prompt-language.ts`
- 语言状态：`components/language-provider.tsx`
- 出题 API：`app/api/question/route.ts`
- 追问 API：`app/api/follow-up/route.ts`
- 评分 API：`app/api/scoring/route.ts`
- 评分服务：`lib/scoring/scoring-service.ts`
- 评分维度：`lib/scoring/schema.ts`

### 验证命令

```powershell
node scripts/run-framework.mjs build
node scripts/check-scoring-validation.mjs
node scripts/check-follow-up-flows.mjs
node scripts/check-scoring-flows.mjs
```

- 生产构建通过。
- 评分 schema 校验通过。
- 追问与评分真实 AI 流程通过。

### 已知技术债

- `tsc --noEmit` 存在 Cloudflare `Env` 类型声明缺失和 `transcription/route.ts` 的 `Uint8Array` 类型兼容问题。
- ESLint 仍保留若干既有规则告警，主要为 effect 内 setState、内部 `<a>` 和 `window.location` 导航策略。
- `README.md` 仍较旧，部分描述与真实实现不一致。