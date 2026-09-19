# EclipSay v0.1（即言）

EclipSay 是一款面向大学生和年轻职场人的 AI 表达训练产品。用户通过真实语音完成一次主回答和连续追问，最后获得结构化评分与可执行的改进建议。

## 核心训练模式

- **即兴表达**：面对开放问题，快速组织观点、理由和例子。
- **概念解释**：用自己的语言讲清一个概念，并应对边界、例子和应用追问。
- **模拟面试**：在连续面试追问中说明真实经历、个人行动、判断依据和结果。

题目难度由系统按简单、普通、困难三个等级自动生成。即兴表达和概念解释各包含 1 个主问题与 2 次追问，模拟面试包含 1 个主问题与 5 次追问。

## 已实现功能

- 中文与英文训练界面、题目和 AI 追问
- 浏览器麦克风录音、试听、重新录制和手动修正转写
- 腾讯云中英文语音识别，失败时自动重试并保留原始录音
- DeepSeek 动态生成即兴表达题目、模拟面试题目和上下文追问
- 概念解释分级术语题库与近期题目去重
- 三种模式独立评分 Prompt、100 分制评分和四项维度反馈
- 英文训练保留英文原始对话，AI 综合反馈统一使用中文
- API 超时、鉴权、余额、限流和服务异常提示
- 按 IP 的轻量请求限流与输入长度保护
- 会话与成功评分结果保存在当前浏览器会话中

## 用户流程

```text
选择训练模式
→ 系统生成题目和难度
→ 准备
→ 录音作答
→ 语音转文字并确认
→ AI 动态追问
→ 完成全部轮次
→ AI 评分与改进建议
```

## 技术栈

- React 19 / Next.js 16 API 兼容结构
- Vinext / Vite / Tailwind CSS
- Cloudflare Workers 兼容服务端运行时
- DeepSeek OpenAI-compatible API
- 腾讯云语音识别 API
- Zod 评分结果校验

## 本地运行

要求 Node.js `>= 22.13.0`。

```bash
npm install
cp .env.example .env.local
npm run dev
```

Windows PowerShell 可使用：

```powershell
Copy-Item .env.example .env.local
npm run dev
```

默认开发地址为 `http://localhost:5173`。

## 环境变量

在 `.env.local` 中配置：

```text
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-flash

TENCENT_ASR_APP_ID=
TENCENT_ASR_SECRET_ID=
TENCENT_ASR_SECRET_KEY=
TENCENT_ASR_ENGINE=16k_zh
```

所有密钥只能配置在服务端环境变量中。`.env*` 已被 Git 忽略，仓库仅保留不含密钥的 `.env.example`。

## 构建与验证

```bash
npm run build
node scripts/check-scoring-validation.mjs
```

涉及 AI 接口的完整测试需要先配置 DeepSeek 和腾讯云凭据。

## 数据与隐私说明

- 录音首先保存在浏览器内存中，用户可以试听或重新录制。
- 转写时，音频会上传至本项目的服务端接口并转交腾讯云语音识别处理。
- 应用当前不提供账号系统，也不建立用户回答数据库。
- 浏览器刷新或关闭页面后，未持久化的录音可能丢失。

## 当前边界

EclipSay v0.1 聚焦验证“语音回答 → AI 追问 → 评分反馈”的核心闭环，暂不包含账号体系、跨设备历史记录、课程系统、排行榜或社交功能。
