# EclipSay 即言

面向大学生和年轻职场人的语音训练 Web 应用。用户按题目准备并录音，核对转写后获得评分、依据和下一次练习建议。

[在线体验](https://eclipsay.zaneclipse.com/) · [迭代记录](CHANGELOG.md) · [产品与技术指南](ECLIPSAY_PRODUCT_TECH_GUIDE.md)

![EclipSay 训练模式，历史版本界面](docs/screenshots/training-modes.png)

## 能做什么

- 中文和英文的即兴表达、概念解释、模拟面试和模拟演讲。模拟面试支持结合背景材料出题和多轮追问。
- IELTS Speaking 支持分项和完整模拟。文本评分覆盖流利与连贯、词汇和语法，发音单独使用声学评测。
- 支持核对转写后再提交评分、保存训练记录和同题重练。论文答辩目前只有入口占位。

桌面项目材料记录了首版 29 条反馈，其中 20 条自报完成练习并看到评分。该数字来自首版反馈，反映流程完成情况。IELTS 分数仅供自练，未经专业考官校准。后台处理、账号及存储的本地候选仍需独立验收，正式站的运行版本以部署记录为准。未配置外部服务时，健康检查会报告配置未就绪。

## 实现与目录

```mermaid
flowchart LR
    UI["浏览器录音和练习会话"] --> API["App Router API"]
    API --> ASR["腾讯云 ASR"]
    ASR --> Text["用户核对转写"]
    Text --> Score["DeepSeek 出题、追问与文本评估"]
    API --> SOE["腾讯云 SOE 发音评测"]
    Score --> Report["结构校验与反馈"]
    SOE --> Report
    Report --> Data["本地或账号训练记录"]
```

React、TypeScript、Next.js App Router、Vinext / Vite、Tailwind CSS 和 Zod。页面及 API 在 `app/`，训练组件在 `components/`，会话逻辑和评分规则在 `lib/`，数据表定义和迁移在 `db/`、`drizzle/`，回归检查在 `scripts/`。

## 本地运行

使用 Node.js 22.21.1 和 npm。将 [.env.example](.env.example) 复制为 `.env.local`，仅向本机文件写入配置。

```sh
npm ci --no-audit --no-fund
npm run dev
npm run check:baseline
```

打开 [本地首页](http://localhost:5173/)。真实出题和评分需要 DeepSeek 配置，录音转写需要腾讯云 ASR，发音需要相应 SOE 配置。账号流程还需要测试用 CloudBase 环境、匿名角色的可发布密钥及应用自己的 Cookie 签名密钥。录音需浏览器授权，外部演示需安全上下文。离线检查适合验证代码和界面，真实服务需要另行验收。

## 迭代与贡献

- 早期完成普通训练和 IELTS 的练习与评分流程，同步前端展示与训练入口。
- [#11](https://github.com/muzy7810/EclipSay-v0.1/pull/11) 整合 MVP。
- [#13](https://github.com/muzy7810/EclipSay-v0.1/pull/13) 将新访客的登录页提到训练前。
- [#14](https://github.com/muzy7810/EclipSay-v0.1/pull/14) 增加私有训练用量汇总工具。

这是穆泽友的独立项目，负责产品设计、开发整合与上线维护。首版体验反馈来自参与试用的用户。服务接口由 DeepSeek、腾讯云和 CloudBase 提供。
