# EclipSay

> 把想法说清楚，把知识讲明白。

正式网站：[eclipsay.zaneclipse.com](https://eclipsay.zaneclipse.com)

EclipSay 是面向大学生和年轻职场人的 AI 表达训练 Web 应用。围绕「理解任务 → 准备 → 语音表达 → 核对转写 → 评分反馈 → 再练」组织练习，支持中文、英文和 IELTS Speaking 专项训练。

本文按 2026-11-02 当前 R1 分支核对；功能存在、历史验证与生产验收分别说明，不将开发版本等同于线上版本。

## R1 上线准备候选

当前 `codex/r1-g3-background` 分支已包含账号登录、共用会话恢复、游客三轮体验、简历/DOCX/PDF/文本与岗位方向面试、训练历史与保存回放、同题重练、个人概览、自愿训练榜、账号学习数据导出/清除、游客本地数据清理、帮助、隐私说明、使用条款、404/运行错误恢复和 `/api/health` 配置状态检查。

候选已通过 18 项统一离线/构建基线，以及真实隔离 PG17 的数据导出与清除检查。正式域名可能仍是较早的 main 版本；当前分支尚未推送、合并或部署，不能把本地候选描述为已经上线。

## 训练模式

| 模式 | 当前流程 | 训练语言 |
|---|---|---|
| 即兴表达 | 简短主题、单一参考框架、准备和一次主回答；不追问 | 中文 / 英文 |
| 概念解释 | 从审核词库抽取术语，允许查阅资料，再用自己的语言解释；不追问 | 中文 / 英文 |
| 模拟面试 | 从真实经历出发回答主问题，再完成 5 次上下文追问 | 中文 / 英文 |
| 模拟演讲 | 按身份、场景、听众、目标和时长完成任务卡；依任务配置进行 0–3 次互动追问 | 中文 / 英文 |
| IELTS Speaking | Part 1、Part 2、Part 3 分项练习或完整模拟 | 英文 |

论文答辩仅保留「即将推出」入口，尚未开放。内部模式 ID `defense` 表示模拟面试，与 `thesis_defense` 不同。

基础训练与专项训练在首页分组；每个普通模式独立选择训练语言，首页为中文，不是全站中英文界面切换。

## 核心能力

- 浏览器麦克风录音、试听、重新录制、语音转写及手动修正；腾讯云 ASR 提供中英文识别和可用的时间戳。
- 即兴主题、面试题与演讲任务支持 DeepSeek 生成；概念解释使用审核词库，出题失败时有本地回退路径，题目选择包含近期去重。
- 基础模式提供参考框架；反馈以实际表达为依据，不因使用某个框架而直接加分。
- 普通训练的 AI 点评随训练语言生成，原始题目与回答保留原语言；IELTS 的评分解释使用中文。
- 普通模式提供内容评分、评分依据、主要问题、下一步建议及回答复盘；另展示可用的语速、停顿、填充词和重复等表达观察。
- 登录后训练与评分保存到隔离 CloudBase PG，可在其他浏览器重新登录后恢复；游客记录保存在当前浏览器，最多 50 条，并可主动导入账号。
- 支持同题重练、个人训练概览、按评分版本比较及自愿参加的每周训练榜。
- 账号页可导出 JSON 学习数据或永久清除账号学习数据；帮助、隐私与条款页公开可访问。
- 包含请求取消、重试、过期结果隔离、重复操作防护，以及输入大小、来源和单实例请求限流保护。这些不等同于跨实例费用硬额度。

### 普通训练评分

各模式使用独立标准，四项各 25 分，总分为四项直接相加（100 分制）。

| 模式 | 四项维度 |
|---|---|
| 即兴表达 | 主题聚焦度、结构清晰度、内容充实度、表达连贯度 |
| 概念解释 | 理解准确度、通俗解释能力、例子恰当度、完整度与边界 |
| 模拟面试 | 回答质量、结构与逻辑、可信度与个人贡献、追问应对 |
| 模拟演讲 | 任务完成度、结构与推进、听众与目标意识、内容与回应质量 |

基础模式使用五档评分锚点。内容分与表达观察分别呈现，输出经过 Zod 结构校验与维度检查。

### IELTS Speaking

- 内置题库支持三个 Part 和完整模拟；当前完整模拟共 10 题，Part 3 按题库推进，不动态生成追问。
- Part 1 / 2 / 3 的回答上限分别为 30 / 120 / 60 秒，是当前产品练习设置。
- 转写与腾讯云 SOE-N 发音评测并行；较长音频支持分段处理。
- 流利与连贯、词汇、语法三项基于文本评分；发音另以声学评测数据独立请求评分，不向发音评分请求提供回答文本或其他维度分数。
- 发音不可评估时不生成发音分和综合分；四项齐全时按平均值取到 0.5 分显示综合分。
- 分数仅供练习参考，尚未经专业考官校准，不代表官方 IELTS 成绩。

## 技术栈与代码入口

React 19、TypeScript、Next.js 16 App Router/API 结构、Vinext / Vite、Tailwind CSS 4、Cloudflare Workers 兼容运行时；DeepSeek OpenAI-compatible API、腾讯云 ASR / SOE-N、Zod。

| 路径 | 内容 |
|---|---|
| `app/page.tsx`、`lib/practice-session.ts` | 首页、模式配置、普通训练会话 |
| `app/practice/page.tsx`、`app/feedback/page.tsx` | 普通训练与结果页 |
| `app/ielts/`、`lib/ielts/` | IELTS 设置、题库、练习、会话与结果 |
| `app/api/` | 出题、追问、转写、普通评分、IELTS 评分与发音接口 |
| `lib/scoring/`、`lib/delivery/` | 评分标准、结果校验与表达观察 |
| `hooks/` | 录音、转写与操作生命周期管理 |
| `scripts/check-*.mjs` | 专项验证脚本 |

## 本地运行

要求 Node.js `>=22.13.0`。从仓库根目录运行：

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Windows PowerShell 复制配置文件：

```powershell
Copy-Item .env.example .env.local
```

默认开发地址为 `http://localhost:5173`。无密钥可查看界面及部分本地回退，真实识别、AI 追问和评分需要对应服务配置。浏览器录音需要 localhost 或 HTTPS 安全上下文及麦克风权限。

### 环境变量

```dotenv
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-flash

TENCENT_ASR_APP_ID=
TENCENT_ASR_SECRET_ID=
TENCENT_ASR_SECRET_KEY=
TENCENT_ASR_ENGINE=16k_zh

# 开启 IELTS 发音评测；模板默认关闭
TENCENT_SOE_POC_ENABLED=1

# 可选：SOE 与 ASR 使用不同腾讯云账号时配置
# TENCENT_SOE_APP_ID=
# TENCENT_SOE_SECRET_ID=
# TENCENT_SOE_SECRET_KEY=
```

密钥仅配置在服务端环境变量，不能写入客户端或提交到 Git。启用 SOE 还需账号具有对应服务权限；关闭开关时不应期待获得完整 IELTS 四项分数。

### 构建与检查

```bash
npx tsc --noEmit
npm run lint
npm run build
node scripts/check-scoring-validation.mjs
node scripts/check-training-lifecycle.mjs
node scripts/check-release-adversarial.mjs
```

`dev/build` 通过 `scripts/run-framework.mjs` 选择执行配置；干净克隆默认 portable，使用 Vinext。构建后的本地 Workers 预览可运行 `npm start`，默认读取 `dist/server/wrangler.json`。标准 Next 与实际托管平台的部署配置需分别核对；本地构建成功不能替代线上验收。部分检查脚本需要运行中的服务或真实凭据，执行前请阅读脚本要求。

## R1 开发基线

后续迭代从独立干净工作副本运行，要求 Node.js `>=22.13.0`、npm 和 Git：

```bash
npm ci --no-audit --no-fund
npm run check:baseline
```

该入口执行类型、lint、现有训练回归、两套构建及本地 HTTP 检查共 17 项，结果写入被忽略的 `artifacts/g0/`。它拒绝带有效本地环境文件的工作副本，过滤服务凭据并限制 Node 网络到回环地址；不会调用真实模型或语音服务。已有配置应保留在原工作区，使用独立副本执行检查。

GitHub Actions 工作流已准备，是否在远端运行以实际 Actions 记录为准。本地通过不代表云端 CI、生产部署或真实手机录音已通过。

G0补齐结果：上海CloudBase独立PG测试环境已授权，云环境5项、本地PostgreSQL 7项检查通过，GitHub Actions已实际通过。重复云环境核验用 `npm run env:cloud:check`，需要有效CLI授权；详细依据和免费环境限制见下方接入说明。G0当时未实现产品账号或训练历史，后续进展见下文。

账号部分 G1-1B 提供账号页面、邮箱注册、登录、共享会话刷新、退出与找回流程，已完成测试环境验收，尚未部署正式站。注册和新密码重置执行 CloudBase 当前规则：8–32位、以字母或数字开头，并在小写字母、大写字母、数字、允许符号 `()!@#$%^&*|?><_-` 中至少使用三类；已有历史密码仍可登录，避免账号被新规则锁死。`/account/data`对账号、游客和未登录用户给出明确身份说明，账号云端数据与当前浏览器游客记录分开管理。运行方法、会话策略及待验收项见 [完整账号流程](docs/r1/G1_ACCOUNT_FLOWS.md)；[认证最小通路](docs/r1/G1_AUTH_FOUNDATION.md)保留 G1-1A 的历史结果。本分支继续推进数据基础，训练历史仍待后续单元。

G1-2 数据基础分支新增真实 PG17 八表、版本迁移、用户 JWT 数据访问层，以及持久化 GET/PATCH `/api/me`。七张训练业务表本批仅允许本人读取，训练写入和历史界面尚未接入；运行方式和验证边界见 [业务数据基础](docs/r1/G1_DATA_FOUNDATION.md)。账号 G1-1B 已完成验收，整个 G1 仍在推进。

- [G0 运行、环境清单和验证边界](docs/r1/BASELINE.md)
- [R1 产品、数据与接口契约](docs/r1/CONTRACTS.md)
- [阶段任务与当前阻塞](docs/r1/TASKS.md)
- [完整规划](docs/r1/PLAN.md)
- [国内CloudBase接入与本地数据库](docs/r1/CLOUDBASE_SETUP.md)

## 数据与隐私

录音首先保存在浏览器内存，识别时经服务端转交腾讯云；IELTS 发音评测也会传送音频。题目、回答及相关评测数据按接口职责发往 DeepSeek 生成反馈。当前业务数据库不长期保存原始音频。

登录账号、学习档案、会话、回答、评分和活动事件保存在隔离 CloudBase PG，并按用户权限隔离。游客记录只保存在当前浏览器；清除站点数据后无法恢复。登录后可从 `/account/data` 下载或清除账号学习数据，完整说明见 `/privacy`。

## 验证记录与当前边界

仓库交接记录包含类型检查、构建、评分校验、生命周期与对抗回归，以及部分真人即兴、面试和 IELTS 练习记录；不同记录的观测范围不同，不能据此认定所有模式与设备已完整验收。2026-11-02 的上线准备基线为 18/18，包含新增账号数据控制、全部页面路由和两套构建；真实设备、实际邮件送达、独立用户评审及部署仍需单独验收。

正式站已发布；2026-10-19 复查首页及五个训练/结果路由均返回 HTTP 200。此次维护仅更新文档和仓库信息，未重新调用真实付费服务或完成手机录音验收。扩大使用前仍需核对运行时版本、环境变量和付费接口跨实例额度，并完成 HTTPS 手机实机及权限拒绝、设备中断、失败恢复等验收；依赖审计也需按当前环境复查。

进一步说明：

- [当前状态与历史验证](CURRENT_STATUS.md)
- [上线准备、剩余门槛与发布顺序](docs/r1/LAUNCH_READINESS.md)
- [英文流程与恢复机制](ENGLISH_FLOW_REFACTOR.md)
- [录音分析时延](RECORDING_LATENCY.md)
- [发布前审查](RELEASE_ADVERSARIAL_REVIEW.md)
- [最小发布验收](MINIMAL_RELEASE_ACCEPTANCE.md)
- [移动端恢复验收](MOBILE_RECOVERY_ACCEPTANCE.md)

这些文档包含历史工作区、分支和时间点记录；当前功能以代码为准，部署状态以实际环境为准。
