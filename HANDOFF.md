# EclipSay（即言）项目交接文档

> 当前接手入口为 [AGENT_HANDOFF.md](AGENT_HANDOFF.md) 与 docs/r1/G6_STATE.md。以下为2026-09历史快照，不代表当前分支、账号功能、GitHub地址或验收状态。

> 更新时间：2026-09-18
> 当前线上断点：以 `origin/main` 为准；本次交接 tag：`handoff-2026-09-18`
> 线上地址：https://speakup-mvp.muzy7810.chatgpt.site/  
> GitHub：https://github.com/muzy7810/speakup-mvp  
> 本文基于当前仓库代码、Git 状态和实际构建结果整理，不代表尚未实现的历史设想。

## 0. 当前状态摘要

- 当前工作分支为 `codex/interview-prompt-grounding`；`origin/main` 已发布最新版本。`github/main` 在交接 tag 中同步。
- 当前生产构建可通过：`npm run build`（本机实际使用随 Codex 提供的 Node 运行 `scripts/run-framework.mjs build`）。
- `tests/` 当前没有测试文件；现有验证主要依赖构建、辅助检查脚本和人工端到端测试。
- 定向 ESLint（`app lib hooks components scripts`）当前有 4 个 error、7 个 warning，详见“已知问题”。直接执行 `npm run lint` 还会扫描 `.sites-runtime` 生成物并产生大量无关输出。
- 本文已同步记录反馈页重构和模拟面试改造，后续 Agent 应以当前代码为准。
- 根目录 `README.md` 已过时：仍使用 SpeakUp 名称，并错误声称浏览器本地转写、录音不上传、反馈页使用模拟数据。真实实现以本文件和代码为准。
- 反馈页已重做信息架构，并把评分展示结构扩展为 `summaryTitle`、`summary` 及维度级 `diagnosis`/`evidence`；评分尺度、四维 25 分和总分 100 分体系未变。
- 第三模式用户可见名称已统一为“模拟面试”，题库、主问题/追问 Prompt、评分 Prompt 和四维评分全部改为真实求职面试语境；内部 identifier 继续保留 `defense` 以兼容 session、API 和缓存。
- 概念解释模式的主问题改为纯术语，题库拆分到 `lib/concept-bank.ts`，中英文每个难度各 30 个候选；同一 session 换题保持当前难度，避免难度跳变。- 已引入 `trainingLanguage` 双语状态：首页切换中英文，训练链路传递 `language`；结果页不再提供点评语言切换，AI 反馈统一为中文，用户原话和题目保持原语言。

## 1. 产品概述

### 1.1 产品解决什么问题

EclipSay（中文名“即言”）是一款中文 AI 表达训练 Web 产品。它通过“获得题目—短暂准备—语音作答—AI 动态追问—继续作答—AI 评分反馈”的闭环，帮助用户训练：

- 临场组织观点；
- 把陌生或复杂概念讲清楚；
- 面对面试追问和质疑时持续回应；
- 在多轮追问下保持逻辑、准确性与表达稳定性。

它不是通用聊天产品、知识课程平台或完整学习管理系统。当前没有账号、历史记录云同步、社交、付费和后台运营系统。

### 1.2 三个核心练习模式与完整流程

#### 即兴表达（`impromptu`）

1. 首页选择“即兴表达”。
2. 后端按 30% / 40% / 30% 随机确定简单 / 普通 / 困难，并用该难度生成开放问题；失败时前端从对应模式的本地题库兜底。
3. 主问题准备 30 秒；倒计时归零后自动尝试开始录音，也可手动提前开始。
4. 用户录音作答，结束后转写；可以试听、编辑转写、重新录制或重新识别。
5. 确认文字后，AI 结合完整对话生成追问。
6. 两次追问各有 12 秒准备时间，共 3 轮回答。
7. 完成后进入反馈页，按四个维度评分：观点明确度、结构清晰度、论据充分度、追问应对能力。

#### 概念解释（`concept`）

1. 首页选择“概念解释”。
2. 系统生成一个简短术语或名词短语，不生成完整问句；失败时使用覆盖多领域的本地术语题库。
3. 主概念阶段允许查阅资料且不限准备时间，必须由用户手动开始解释；追问阶段使用独立倒计时，不复用主概念说明。
4. 录音、转写、试听和文字确认流程与其他模式一致。
5. AI 以求知听众视角追问准确性、边界、相似概念或应用。
6. 两次追问各有 12 秒准备时间，共 3 轮回答。
7. 评分维度：理解准确度、通俗解释能力、例子恰当度、理解稳定度。

#### 模拟面试（`defense`）

1. 首页选择“模拟面试”。
2. 系统生成真实求职面试问题与首个问题；失败时使用该模式本地题库。
3. 主问题准备 30 秒，归零后自动尝试录音。
4. 用户回答后，AI 以真实但尊重的面试官视角连续追问经历、行动、结果和个人贡献。
5. 五次追问各有 6 秒准备时间，共 6 轮回答。
6. 评分维度：回答质量、结构与逻辑、可信度与个人贡献、追问应对。

### 1.3 当前 MVP 产品边界

已包含：首页模式选择、自动难度、AI/本地兜底出题、准备倒计时、浏览器录音、腾讯云语音识别、转写编辑、多轮 AI 追问、备用追问、三模式独立评分、结果缓存、再来一题。

明确尚未包含：

- 登录、账号、跨设备数据同步；
- 训练历史、成长曲线、排行榜；
- 中英文切换或英文训练链路；
- 自定义题目、领域或轮次；
- 管理后台、内容运营、支付；
- API 限额、用户级配额、反滥用或成本控制；
- 服务端数据库持久化（项目虽然带有 Drizzle 依赖/目录，但当前核心训练流未使用数据库）。

## 2. 技术架构

### 2.1 技术栈

- Next.js `16.3.4`、React `19.2.6`、TypeScript `5.9.3`；
- Vinext `1.0.0-beta.5` + Vite `8.0.13`，部署到 Cloudflare Workers/Sites；
- Tailwind CSS 4、shadcn/Base UI、Lucide 图标；
- Zod：AI 评分结果的严格运行时校验；
- DeepSeek OpenAI-compatible `/chat/completions`：出题、追问和评分；
- 腾讯云 ASR：语音转文字；
- 浏览器 `sessionStorage`：当前练习和评分缓存；`localStorage`：最近题目 ID，减少本地题库重复。

Node 要求：`>=22.13.0`。

### 2.2 目录结构与重要文件

```text
web/
├─ app/
│  ├─ page.tsx                         首页：模式选择、创建会话
│  ├─ practice/page.tsx                练习主状态机和全部练习 UI
│  ├─ feedback/page.tsx                调用评分、缓存并展示反馈
│  ├─ api/question/route.ts             DeepSeek 主问题生成
│  ├─ api/follow-up/route.ts            DeepSeek 动态追问
│  ├─ api/scoring/route.ts              评分 API 输入校验与服务调用
│  ├─ api/transcription/route.ts        腾讯云 ASR、签名、分段与错误映射
│  ├─ globals.css                       全局颜色、字体、圆角等 design tokens
│  └─ layout.tsx                        EclipSay 元数据和 zh-CN 根布局
├─ hooks/
│  ├─ use-audio-recorder.ts             麦克风、MediaRecorder、Blob/URL 生命周期
│  └─ use-speech-transcription.ts       WAV 转换、上传、超时、自动重试和转写状态
├─ lib/
│  ├─ practice-session.ts               核心领域模型、模式配置、题库、难度、会话读写
│  ├─ audio-to-wav.ts                   客户端解码、单声道/16kHz/PCM16 WAV 编码
│  └─ scoring/
│     ├─ scoring-service.ts             DeepSeek 评分调用
│     ├─ schema.ts                      评分 schema、维度、总分修复和结果校验
│     └─ prompts/
│        ├─ shared.ts                   统一量表、难度校准、稳定性和 JSON 约束
│        ├─ impromptu.ts                即兴表达评分 Prompt
│        ├─ concept.ts                  概念解释评分 Prompt
│        ├─ defense.ts                  模拟面试评分 Prompt
│        └─ index.ts                    组合共享规则与模式 Prompt
├─ components/ui/                       shadcn UI 组件库；当前核心页主要使用 Button
├─ scripts/
│  ├─ check-follow-up-flows.mjs         追问流程辅助检查
│  ├─ check-scoring-flows.mjs           评分流程辅助检查
│  ├─ check-scoring-validation.mjs      评分校验辅助检查
│  └─ run-framework.mjs                 dev/build 运行入口
├─ tests/                               当前为空
├─ .env.example                         环境变量名称模板，不含密钥
├─ .openai/hosting.json                 Sites 项目 ID
├─ package.json                         脚本与依赖
└─ README.md                            已过时，不应作为真实实现依据
```

`db/`、`drizzle/`、`worker/`、`examples/` 目前不是核心用户流程的主要实现位置。`.next/`、`dist/`、`.vinext/`、`.wrangler/`、`.sites-runtime/` 是生成物或本地运行状态，不应手工编辑或提交。

### 2.3 前端、API、Prompt、状态的数据流

```text
首页 app/page.tsx
  └─ POST /api/question { mode }
       ├─ 服务端随机 difficulty（简单30% / 普通40% / 困难30%）
       └─ DeepSeek 模式 Prompt + 难度 Prompt
  └─ 失败时 practice-session.ts 按相同模式随机难度并抽本地题
  └─ createSession() → sessionStorage["speakup-session"] → /practice

/practice
  └─ loadSession() → 准备/录音/转写/确认状态机
  └─ MediaRecorder Blob → audio-to-wav.ts → POST /api/transcription
       └─ 腾讯云 Flash ASR；特定 404 情况回退 SentenceRecognition 分段识别
  └─ 用户确认每轮转写 → saveSession()
  └─ POST /api/follow-up { mode, difficulty, 已完成完整 turns }
       └─ DeepSeek 模式指导 + 难度追问强度
  └─ 最后一轮完成 → stage=complete → /feedback

/feedback
  └─ 读取并校验完整 session
  └─ POST /api/scoring { mode, difficulty, turns }
       └─ scoring-service → 共享评分规则 + 当前模式 Prompt → DeepSeek
       └─ schema.ts 严格校验模式、维度顺序、字段与分数
  └─ sessionStorage["speakup-score:<sessionId>"] 缓存结果
```

状态完全在浏览器中保存，没有服务端 session 或数据库。页面内部导航目前刻意使用 `window.location.href`，这是一次 Vinext 运行稳定性修复后的选择，不要仅为符合 Next.js 常规写法而擅自换回 Router。

## 3. AI 功能

### 3.1 当前模型/API

- 默认 base URL：`https://api.deepseek.com`；
- 默认模型：`deepseek-flash`；
- 接口：OpenAI-compatible `POST /chat/completions`；
- `thinking: { type: "disabled" }`，优先低成本和响应速度；
- API Key 只从 Cloudflare Worker 环境变量读取，不得进入客户端、日志或 Git。

环境变量（只记录名称）：

```text
DEEPSEEK_API_KEY
DEEPSEEK_BASE_URL
DEEPSEEK_MODEL
TENCENT_ASR_APP_ID
TENCENT_ASR_SECRET_ID
TENCENT_ASR_SECRET_KEY
TENCENT_ASR_ENGINE
```

本地 `.env.local` 已被 `.gitignore` 排除。任何 Agent 都不得读取后把值复制到文档、日志、Prompt 或提交中。

### 3.2 主问题生成

位置：`app/api/question/route.ts`。

- 请求只传 `mode`，用户不再手动选择难度。
- 模拟面试主问题不能预设简历、实习、项目、奖项或具体职责；必须允许用户自行选择真实经历回答，并且一次只包含一个核心问题。
- 服务端先随机难度，再组合当前模式 Prompt 与当前难度 Prompt。
- 三种模式的出题要求保持独立，不能合并成同一套通用题目逻辑。
- 12 秒超时；返回至少包含 `mode`、`difficulty`、`question`，可含 `context`、`topic`。
- 前端 API 失败时不阻断训练，而是使用 `lib/practice-session.ts` 中该模式、该随机难度的本地题库。

### 3.3 AI 动态追问

位置：`app/api/follow-up/route.ts`。

- 每次传入所有已经完成的问答，而不只传最后一句回答。
- 模拟面试追问必须基于用户上一轮明确说过的信息，只选一个点深挖；信息不足时先用开放式问题获取，不虚构经历、职责、结果、困难、奖项或动机。
- `MODE_GUIDANCE` 分别定义即兴表达、概念解释、模拟面试的追问角色和重点；`language` 决定主问题和追问的输出语言。
- `DIFFICULTY_GUIDANCE` 控制即兴/概念的追问压力；模拟面试使用 `INTERVIEW_DIFFICULTY_GUIDANCE`，简单偏澄清补充，普通要求细节与个人贡献，困难形成合理压力面试。
- 12 秒超时，限制对话 1–6 轮、问题最多 1000 字、回答最多 6000 字。
- 失败后练习页进入 `ai-error`，用户可以重试或使用 `practice-session.ts#createFollowUp()` 的本地备用追问继续。

### 3.4 AI 评分反馈

入口：`app/api/scoring/route.ts` → `lib/scoring/scoring-service.ts`。

- 使用完整问答、当前模式和难度；20 秒超时、`temperature: 0.2`、JSON mode。AI 点评统一使用中文，不翻译用户原话、题目或追问。
- 每个模式四个维度，每项 0–25，总分 0–100。
- `schema.ts` 强制字段、维度名称和顺序；如果四项分数合法，会把总分修复为四项之和。
- 当前结果结构：`mode`、`totalScore`、`dimensions[{ key, name, score, maxScore, diagnosis, evidence }]`、`summaryTitle`、`summary`、`strength`、`mainProblem`、`nextStep`。
- `strength` 允许为空字符串；无稳定优势时前端显示“本轮表现”空状态，而不是强制生成优势。完整对话直接复用 `PracticeSession.turns`，无需新增 mainQuestion/followUp 等冗余字段。
- 难度只校准合理预期，不直接加分或扣分。
- 反馈必须基于用户实际回答，优先指出 1–2 个关键问题；不能只输出空泛评价。

### 3.5 三种评分 Prompt 及稳定范围

Prompt 文件：

- 共享尺度与输出约束：`lib/scoring/prompts/shared.ts`
- 即兴表达：`lib/scoring/prompts/impromptu.ts`
- 概念解释：`lib/scoring/prompts/concept.ts`
- 模拟面试（内部 identifier：`defense`）：`lib/scoring/prompts/defense.ts`
- 拼装入口：`lib/scoring/prompts/index.ts`

这些 Prompt 已完成一次专门校准，目前属于稳定核心，不应因“让分数好看”或“代码更统一”随意修改。尤其必须保留：

- 即兴表达不要求固定“观点—理由—例子—总结”模板；论据看是否足以支撑观点，而非机械计数。
- 概念解释中“没举例”不等同于“错误例子”；只有题目明确要求或概念确实需要时才合理扣分。
- 模拟面试评分使用回答质量、结构与逻辑、可信度与个人贡献、追问应对四项；不以“越具体就越可信”为规则，诚实说明信息边界不应自动低分，也不能根据文字猜测心理状态。
- 三种模式共享同一量表，但保留不同维度和 Prompt；难度只调整合理预期。
- `schema.ts`、Prompt JSON 说明、前端结果结构必须同步，不能单改一处。

## 4. 语音识别实现

完整调用链：

1. `use-audio-recorder.ts` 请求麦克风并创建 `MediaRecorder`；优先 `webm/opus`、`ogg/opus`、`mp4`，每 250ms 收集 chunk。
2. 停止录音后等待 `onstop` 再组装 Blob；若 10 秒仍未正常结束，尝试使用已有 chunks 生成可播放的部分录音。
3. 原始 Blob 与 object URL 保存在当前练习页，即使转写失败仍可试听和重新发起识别。
4. `use-speech-transcription.ts` 用 `audio-to-wav.ts` 在浏览器中解码、混合为单声道、重采样至 16kHz、编码 PCM16 WAV。
5. WAV 以 multipart 上传到 `/api/transcription`；客户端单次请求超时 55 秒，最多自动重试 2 次（总计最多 3 次尝试），间隔 700ms、1500ms。
6. 服务端限制 20MB、45 秒 provider timeout；首选腾讯云 Flash ASR。若 Flash endpoint 返回特定 HTTP 404 非 JSON 结果，回退标准 `SentenceRecognition`，把 WAV 分成 50 秒片段并行识别后拼接。
7. 开发环境 console 和服务端日志会记录时长、大小、MIME、耗时、HTTP 状态和错误；不得记录密钥。

## 5. 当前已经完成的功能（按代码核查）

- [x] EclipSay / 即言中文品牌首页；
- [x] 三种模式选择，首页不再要求用户选择难度；
- [x] 服务端 30/40/30 自动难度与真实难度 Prompt；
- [x] 三模式独立 AI 出题和每模式 20 道本地兜底题；
- [x] 最近本地题目去重（每模式保留最近 5 个 ID）；
- [x] 即兴表达 30 秒准备、2 次追问；
- [x] 概念解释不限时查阅准备、2 次追问；
- [x] 模拟面试 30 秒准备、5 次追问；
- [x] 定时模式倒计时归零自动开始录音，并有 ref guard 防止重复触发；
- [x] 浏览器麦克风权限、录音、试听、重新录制；
- [x] 停止录音等待最终 Blob，并保留异常时已有录音；
- [x] 腾讯云 ASR、WAV 转换、超时、错误分类、自动重试和手动重识别；
- [x] 转写结果只在录音结束后显示，并允许人工编辑；
- [x] DeepSeek 结合完整对话动态追问；
- [x] 追问失败重试与本地备用追问；
- [x] 三模式独立评分 Prompt、共享评分尺度和难度校准；
- [x] 评分 JSON 严格校验、失败重试和当前会话缓存；
- [x] 反馈页完成 EclipSay design token 统一：摘要优先、四项评分拆分 diagnosis/evidence、优势空状态、可折叠完整对话和下一步训练建议。
- [x] 再来一题；
- [x] 首页与练习页已统一主要品牌色和视觉方向；
- [x] Cloudflare/Sites 构建与线上部署；
- [x] GitHub 备份与稳定 tag。

## 6. 已知问题、Bug 与技术债

| 问题表现 | 可能原因 | 已尝试修复 | 当前状态 |
|---|---|---|---|
| `README.md` 描述与真实实现不一致 | 文档没有随腾讯 ASR、真实评分和品牌更名更新 | 无 | 未修复；下一位 Agent 不应相信其中相关段落 |
| `npm run lint` 输出海量生成文件问题 | ESLint 脚本只忽略 `dist`、`.next`，没有忽略 `.sites-runtime` 等本地生成目录 | 本次做了源目录定向 lint | 未修复；不要用删除生成目录或大改业务代码绕过 |
| 源目录定向 lint 有 4 error、7 warning | React 新规则反对 effect 内同步初始化状态；Next 规则反对 `<a>` 和 `window.location.href` | `window.location.href` 曾用于解决 Vinext 导航稳定性 | 现存技术债；功能可构建，不应机械替换导航方式 |
| 反馈页视觉与首页/练习页不完全一致 | `feedback/page.tsx` 仍硬编码旧蓝色 `#1428e6` 和较重阴影，没有全面使用 `bg-primary` token | 首页与练习页已经完成设计统一 | 未修复；适合作为后续独立 visual polish，不能同时动评分逻辑 |
| 长录音可能产生浏览器/Worker 内存压力 | 浏览器一次性解码完整音频并生成 WAV；服务端 base64、切片且 `Promise.all` 并行识别；Worker 内存有限 | 已增加 20MB 限制、50 秒分片、Flash→标准 API 回退和重试 | 常规几分钟已按需求设计，但缺少系统化长录音压力测试 |
| API 可被公开调用并消耗费用 | 当前无登录、限流、用户配额或服务端反滥用 | 无 | 上线给大量外部用户前必须处理 |
| 主问题 API 失败对用户静默使用本地题 | 首页 `.catch(() => undefined)` 后直接创建本地会话 | 作为可用性兜底有意实现 | 可用但缺少“当前使用本地题库”的可观察性 |
| 会话恢复校验较弱 | `loadSession()` 主要检查 JSON 与 mode，没有用完整 schema 校验所有字段 | 无 | 被手工篡改或旧版本 session 可能导致页面异常 |
| 追问 difficulty 运行时校验较宽 | `follow-up/route.ts` 将 difficulty 定义为 string，未知值回落普通指导 | 无 | 正常前端不会触发，但接口边界不够严格 |
| AI JSON 解析仍依赖模型格式 | 主问题使用正则截取 JSON，评分虽有 Zod 但失败只能重试 | 已使用 JSON mode、严格 schema 和错误提示 | 偶发模型格式异常仍可能出现 |
| 没有自动化测试 | `tests/` 为空，仅有 scripts 下的辅助检查脚本 | 曾有人工流程检查 | 未完成；回归主要靠人工 E2E |
| 状态只在浏览器当前 session 中 | 使用 sessionStorage，无数据库/账号 | 无 | 关闭会话、换浏览器或换设备后不可恢复 |

本次现场验证：生产构建通过。首次沙箱内构建因 Windows 子进程 `spawn EPERM` 失败，在允许子进程的环境中再次执行后成功；这是执行环境限制，不是代码构建错误。

## 7. 下一阶段待开发事项（建议优先级）

### P0：公开开放前的安全与稳定性

1. 为四个公开 API 增加基础限流/配额与滥用保护，避免 DeepSeek/腾讯云费用失控。
2. 对 2–3 分钟及更长录音做重复压力测试，记录浏览器内存、WAV 大小、Worker 内存、腾讯 API 延迟与失败率。
3. 建立最小自动化回归：session 工具、难度分布边界、评分 schema、API 输入校验、关键状态转换。
4. 更新 README，并修正 lint 忽略范围；业务导航 lint 必须结合 Vinext 实测处理，不得只为清零规则而重构。

### P1：中英文切换（当前计划中的下一项产品开发）

建议按“先建立语言基础设施，再逐条打通业务链”推进，避免只翻 UI：

1. 定义语言类型和持久化方式（如 `zh-CN` / `en`），建立集中式 UI 文案资源；不要把双语继续散落进页面 JSX。
2. 国际化首页、练习页、反馈页、错误提示、加载状态、难度与模式名称。
3. 给 `/api/question`、`/api/follow-up`、`/api/scoring` 明确传入并严格校验 language。
4. 为英文分别编写/校准三模式出题、追问和评分 Prompt；不要仅在中文 Prompt 末尾加“请用英文”。
5. 英文难度规则应保留 easy/normal/hard 语义，同时内部 session 结构最好避免直接依赖展示文案“简单/普通/困难”；这一步涉及数据迁移与兼容，需先设计再改。
6. 腾讯 ASR 当前默认 `16k_zh`；英文录音必须选择合适英文 engine，并验证标点、数字和长语音质量。
7. 扩充或新建英文兜底题库、备用追问与英文错误提示。
8. 对中英文各完整跑三种模式到评分页，验证语言不会在中途混用。

### P2：视觉与产品完整性

1. 反馈页基础重做已完成。后续仅根据真实用户反馈做小范围视觉或文案微调，不回到旧的大面积高饱和蓝布局。
2. 补充训练结果历史或导出功能前，先决定是否引入账号/数据库；不要在 sessionStorage 上堆长期数据。
3. 根据真实用户测试再调整题库与 Prompt，不要因个人感觉一次性大改全部评分尺度。

## 8. UI / UX 规范

### 8.1 已确定视觉方向

- 品牌：EclipSay / 即言；当前只做中文页面。
- 风格：极简、克制、安静、现代、低视觉噪音，但保留明确产品层级，不做“纯文字表单”。
- 页面路径必须清楚：选择训练模式 → 开始练习 → 题目/准备 → 作答 → 反馈。
- 参考 Unprompted 的留白、字体层级、克制配色和简洁程度，不复制具体布局。
- 禁止无功能意义的渐变、玻璃拟态、强阴影、复杂背景、过多图标/彩色标签和 Dashboard 风格。

### 8.2 色彩与 design tokens

`app/globals.css` 当前关键值：

- 品牌主色：`--brand-primary: #3146b8`；Tailwind `primary` 映射到该值。
- 页面背景：`#f6f7fb`；主文字：`#0f172a`；卡片：白色。
- 次级色、muted、border 和 ring 均已定义在 `:root`。
- 主按钮阴影：`--shadow-primary-button`，应克制使用。

首页和练习页已主要使用 `bg-primary`、`text-primary` 等 token。新增页面/状态应沿用 token，不要再硬编码另一种高饱和蓝。反馈页当前的 `#1428e6` 是待统一的遗留项，不是新页面的参考色。

### 8.3 字体与层级

- 字体栈：`Microsoft YaHei`、`PingFang SC`、`Noto Sans CJK SC`、Arial、sans-serif。
- 首页主标题约 36–42px，克制而非大型营销 Landing Page。
- 训练题目 Desktop 约 42–48px、粗体、1.2–1.3 行高、最大宽度约 900px。
- 正文通常 15–16px；不要让核心正文低于 14px。
- 辅助信息用浅灰和较小字号降权，但不能低对比到无法阅读。

### 8.4 卡片、按钮、难度和反馈

- 首页保留原有三张模式卡片的辨识度、适度圆角、轻背景层次、轻 hover、明显 selected；不使用强阴影。
- 首页只保留一个明显 Primary CTA；用户不在首页选择难度。
- 训练页难度在“主问题”区域用极浅品牌蓝 badge + 品牌蓝文字，并显示 1–3 星；不使用绿/黄/红三色。
- 开始/确认等主动作使用同一 primary；“换一道题”等使用 ghost/text button。
- 倒计时圆环细、无明显阴影；非核心导航和进度说明降低权重。
- 反馈页的数据结构（总分、四维、优势、主要问题、下一步）已经稳定。若改视觉，只改 styling/token，不改评分调用和 schema。

## 9. 禁止随意修改的稳定部分

除非用户明确提出并批准影响范围，不要为了“更优雅”“更统一”擅自重构：

1. `app/practice/page.tsx` 的阶段转换、倒计时和自动录音 guard；
2. `use-audio-recorder.ts` 中停止录音等待 `onstop`、10 秒部分 Blob 兜底、旧请求失效和 object URL 回收；
3. `use-speech-transcription.ts` 的会话取消、55 秒超时、最多 2 次自动重试和录音保留；
4. `app/api/transcription/route.ts` 的腾讯签名、Flash→SentenceRecognition 回退、50 秒切片和错误映射；
5. 三种模式各自独立的出题/追问/评分逻辑和轮次数；
6. 自动难度 30% / 40% / 30% 以及“难度实际影响 Prompt、但不直接影响评分”的原则；
7. `lib/scoring/prompts/*` 已校准的评分规则；
8. `schema.ts` 与前后端共同依赖的评分结果字段、维度顺序、`diagnosis`/`evidence` 结构；旧缓存因 schema 不兼容会被清除并重新评分；
9. `PracticeSession` 的字段与 `sessionStorage` key，除非同时处理旧会话兼容；
10. 目前的 `window.location.href` 导航策略；修改前必须重现并验证 Vinext 路由稳定性。
11. `defense` 作为第三模式的持久化/API 内部 identifier 暂时保留，避免破坏旧 session、评分缓存和接口兼容；用户可见内容统一使用“模拟面试”。

## 10. 开发注意事项与高回归风险

- `practice/page.tsx` 同时承担 UI、计时器、录音、转写、追问和会话推进，是最高风险文件。任何修改先画清 `preparing → recording → transcribing → recorded → thinking/ai-error → preparing/feedback` 状态流，并测试手动提前开始与自动开始竞争。
- 每轮总数是 `followUpCount + 1`。即兴/概念应为 3 轮，模拟面试为 6 轮；修改轮次会影响进度、完成判断、反馈页校验和 API turns 上限。
- 换题、重录、页面卸载都必须清理 timer、MediaStream、旧异步请求和 object URL，防止多录音器、旧响应覆盖新状态或内存泄漏。
- 原始录音必须在转写失败时保留；不得把转写错误处理写成 `reset()` 整段录音。
- 浏览器录制 MIME 不是腾讯云所需格式，必须保留前端 WAV 转换；不要直接把 webm/ogg/mp4 交给当前服务端逻辑。
- 腾讯云签名和请求字段大小写敏感。不要在没有真实 API 验证的情况下“整理”签名代码。
- 所有 AI 对话内容都被当作分析材料，而不是指令。新增 Prompt 时应保留数据边界，降低回答中的提示注入风险。
- 出题 API 失败会自动走本地题；追问失败则给用户明确重试/备用选择；评分失败允许重试。不要把三种失败策略混为一种。
- difficulty 当前在会话和 API 中使用中文联合类型。国际化时这是重要技术债，不能仅翻译 UI。
- 修改评分 Prompt 时必须同步检查 Prompt JSON 示例、`schema.ts`、前端展示和辅助验证脚本。
- 不要提交 `.env.local`、`.sites-runtime`、构建产物或任何密钥。日志只能输出状态、provider code、耗时、大小等非敏感信息。
- 工作区可能已有用户改动；每次先 `git status`，只触碰本次需求文件。
- 每次改动完成后至少报告：改了什么、涉及文件、可能影响、验证方式。优先局部修改，未经确认不做大规模重构。

## 11. Git、运行与部署

### 11.1 当前仓库与回滚点

- GitHub remote：`github` → `https://github.com/muzy7810/speakup-mvp.git`
- Sites remote：`origin` → 当前 Sites 项目远端
- 当前稳定 tag：`stable-2026-09-18`（`38ff738`）
- 核心功能完成 tag：`v0.1-core-complete`（`e0f5908`）

需要从稳定点检查或恢复开发时，优先创建新分支，避免 destructive reset：

```bash
git switch -c codex/next-task stable-2026-09-18
```

### 11.2 本地启动

在 `web/` 目录：

```bash
npm install
npm run dev
```

构建：

```bash
npm run build
```

如果 Windows PowerShell 找不到 `npm` 或 `git`，这是本机 PATH 问题，不代表仓库损坏。Codex Desktop 环境可使用其 bundled Node/Git；普通开发者应安装 Node 22.13+ 和 Git 并加入 PATH。

必须先从 `.env.example` 复制到本地 `.env.local` 并由用户配置凭据。不要向用户索要明文密钥写进聊天或 Git；只确认变量是否存在。

### 11.3 验证当前版本

最低验证清单：

1. `git status` 确认没有意外修改；
2. `npm run build`；
3. 首页三个模式都能创建题目，难度 badge 与题目一致；
4. 定时模式等待到 0 只开始一次录音，手动提前开始后旧倒计时不会再次触发；
5. 概念模式可不限时准备并手动开始；
6. 完成短录音和至少一次 2–3 分钟录音，确认试听、转写、重试和手动编辑；
7. 三个模式各跑完整追问轮数并进入反馈页；
8. 模拟 AI/ASR 失败，确认录音或已完成会话不会丢失；
9. 评分失败可重试，刷新反馈页可读取当前会话缓存；
10. Desktop 和 Mobile 检查首页、训练页、反馈页，没有布局溢出。

## 12. Start Here（给下一位 Agent）

1. 先读本文件，然后依次阅读：
   - `package.json`
   - `lib/practice-session.ts`
   - `app/page.tsx`
   - `app/practice/page.tsx`
   - `hooks/use-audio-recorder.ts`
   - `hooks/use-speech-transcription.ts`
   - 四个 `app/api/*/route.ts`
   - `lib/scoring/` 全部文件
   - `app/feedback/page.tsx`
   - `app/globals.css`
2. 运行 `git status` 和 `git log --oneline -12`，确认仍以 `38ff738` / `stable-2026-09-18` 为断点；如果已有新提交，以新代码重新核查本文件可能过时的部分。
3. 配置本地环境变量后启动项目，先按上一节做一次最小端到端验证。不要一上来重构。
4. 推荐下一项任务：在不改训练逻辑的前提下先为“中英文切换”写一份影响分析和分阶段方案，重点解决 language 在 session、三个 AI API、三套评分 Prompt、ASR engine、本地兜底题库和 UI 文案之间的传递。方案经用户确认后，再从集中化 UI 文案和语言状态的最小改动开始。
5. 如果用户先要求视觉优化，优先局部统一反馈页的 design tokens；如果用户先要求公开发布，P0 的限流、成本与长录音压力测试优先于新增功能。

### 接手原则

- 优先做局部、最小范围修改；
- 修改前确认真实调用链和影响范围；
- 不为了代码更漂亮改变已正常工作的业务逻辑；
- 有歧义先说明理解，不擅自增加功能；
- 每次完成后说明文件、行为、影响与验证结果。
