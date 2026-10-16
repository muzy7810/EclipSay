# EclipSay 发布前对抗式审查

日期：2026-10-15。分支：`codex/v0.2`。审查的是当前本地工作区；工作区包含此前尚未提交的改造。本轮没有提交、合并、推送或部署。

## 发布判断

**暂不建议合并后立即公开发布。** 已修复可复现的代码阻塞，但公开付费接口的跨实例滥用防护、生产密钥配置与 HTTPS 实机录音验收尚未完成。若 main 会自动发布，应先完成下列发布门槛。本次检查不能证明“没有漏洞”。

### 发布前必须完成

1. **付费接口额度保护。** 当前无用户鉴权，限流仅保存在单进程内存中。已增加单实例每接口 120 次/分钟总量上限、单 IP 限流及 Map 容量限制，但扩容/冷启动会重置或分散额度；非可信代理下 IP 请求头可伪造。Origin 检查也不能阻止脚本直接调用。须在实际托管入口确认分布式限流/访问控制，并在服务商确认可执行的费用或调用额度上限。预算告警本身不等于自动停用。未修改云端策略。
2. **生产配置与真实链路。** 构建产物的本地 Workers 预览可打开页面、调用本地词库，但未配置安全环境绑定时追问返回 503。开发环境 `.env.local` 可用不能证明生产环境已配置。需在 HTTPS 预发布环境核对服务端配置，再完成真实录音→识别→发音评估→评分。不得将密钥写入前端变量或提交到仓库。
3. **手机实机验收。** 本轮只有桌面浏览器 375px 布局抽查及模拟异常回归，未完成手机 Safari/Android 的麦克风拒绝后恢复、断网重试、锁屏/来电中断和录音结果确认。HTTPS 真机验证必须补齐，不能用桌面窄屏代替。

## 已修复的实际问题

| 风险 | 触发及影响 | 修复与验证 |
| --- | --- | --- |
| 高：第三次演讲追问崩溃 | 模式允许最多 3 次追问，本地备用模板仅 2 条；页面在请求 AI 前先读取备用模板，第三轮可直接异常 | 增加第三条中英文备用模板，按真实模板长度保护索引；流程测试强制覆盖 3 次追问 |
| 高：异常 WAV 导致无法推进 | Flash 接口回退分段时，采样率为 0 可使分段步长为 0 | 检查截断 chunk、PCM 格式、16kHz/单声道/16bit、非空且对齐的数据；模拟 404 回退后畸形 WAV 返回 422 |
| 中：错误请求直接 500 | JSON null、数字题目、turns:[null]、原型属性模式名等越过 TS 类型断言 | 统一校验请求体、对象类型、字段、数组及自有属性；对抗请求返回 4xx |
| 中：大请求与慢上传 | 只信任 Content-Length 无法限制无该头的流式请求 | 读取时累计字节并限量；上传读取最多 60 秒；JSON 默认 512KiB、IELTS 1MiB，音频接口保留相应上限 |
| 中：退出后仍等待上游 | 客户端取消未完整传递至生成/评分/识别请求 | 组合请求取消信号与既有超时；测试取消后上游中止、旧结果不污染新题 |
| 中：音频转换卡住 | 解码或 AudioContext.close 长时间不返回 | 解码加 20 秒截止，资源关闭不阻塞错误返回；模拟两个环节均挂起仍可退出 |
| 中：缓存损坏或禁止存储导致流程失败 | 非对象历史、损坏的 IELTS 分数缓存、存储配额异常 | 校验历史结构与评分结果，捕获存储失败，重练/换题正确处理；禁止存储时完整模拟第二个 Part 1 话题仍与第一个不同 |
| 中：普通英文产生无用付费请求 | 开启旧 PoC 标志后，普通英文转写自动额外调用未被评分使用的发音实验接口 | 改为显式启用；IELTS 自身发音调用保留，回归确认普通转写仅发起识别请求 |
| 中：机械/重复追问 | 旧英文长度要求沿用中文字符数、备用面试题过长且多问 | 英文单问 10–35 词；避免固定套话；拒绝完全重复及多个问句；面试备用题改为自然单问，保留英文词间空格 |
| 中：提示注入与错误信息暴露 | 回答可夹带伪系统/改分指令；上游错误可能暴露供应商内部信息 | 提示词明确输入不可信、忽略改分/角色指令；面向用户统一错误文案。一次真实注入用例未强制改成 100 分，但不代表彻底解决注入 |

只对评分提示词增加输入可信边界，未修改评分维度、分数映射或综合分公式。未重新设计 UI、扩写题库或改动 SOE 分段协议。

## 安全依赖检查

- 已更新 Next 16.3.8、React/React DOM/RSC 19.2.8、Vite 8.0.16，并修复可兼容升级的 ws、undici、sharp、image-size 等依赖；未使用 `npm audit fix --force`。
- 全量 `npm audit`：**14 项，critical 0 / high 8 / moderate 4 / low 2**。8 个 high 是未提供补丁的 braces 漏洞及依赖它的构建/检查工具链传递项，不等于 8 条已复现线上攻击路径。moderate/low 主要来自开发与部署工具链。
- `npm audit --omit=dev`：**0 项**。但本项目由 devDependencies 中的 vinext 参与服务端构建，因此不能把该结果解释成“部署产物没有漏洞”。未发现业务接口接收用户 glob 并传给 braces，仍需跟踪工具链上游修复和部署依赖可达性。
- Windows 上旧 Vite 暴露局域网存在已公开的受保护文件读取风险。本轮关闭了本项目此前的 `0.0.0.0:5174` 临时代理，开发服务仅保留回环地址 5173。其他项目的 5174 回环服务未动；旧手机链接已失效。
- 最后构建的 49 个客户端文件与本地配置中 3 个已识别密钥值进行精确匹配：**0 命中**。Git 当前跟踪文件未发现真实 env/录音文件；这不是 Git 全历史密钥审计。artifacts 与 tsbuildinfo 已忽略，含录音/转写的本地 artifacts 不应上传。

官方/上游来源：

- [Vite Windows NTFS fs.deny 绕过公告](https://github.com/vitejs/vite/security/advisories/GHSA-fx2h-pf6j-xcff)
- [ws 内存耗尽公告](https://github.com/websockets/ws/security/advisories/GHSA-96hv-2xvq-fx4p)
- [braces 未修补的递归耗尽公告](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)

## 超时与用户体验结论

1. 录音后仍是整段识别，**本轮没有实现流式识别**。单次上游识别超时 55 秒，最多三次尝试及退避，持续故障时仅该部分即可接近 167 秒。取消现已向上游传播，但不能宣称等待问题已全部消失；真实 P50/P95 未测。
2. 刷新/关闭页面可能丢失尚未提交的内存录音，目前没有完整离开保护或录音持久恢复。普通模式长时间后台计时也仍可能受浏览器节流影响。
3. 普通录音前端没有统一硬上限，极长回答最终会遇到服务器文件/评分文本上限。正常短练习回归通过；超长训练需产品决定上限。
4. 备用演讲题每难度仅 2 道，服务异常时很快重复；未违反冻结要求扩充词库。完全重复追问已有保护，近义重复与语义质量不能靠当前校验完全保证。
5. 概念框架检查已改为验证实际解析后的类型存在。120 个中文概念中约 100 个使用通用概念解释框架，这不是结构非法，但精细领域引导可后续优化；未修改词库。

## 验证结果与边界

| 检查 | 本轮最终结果 | 边界 |
| --- | --- | --- |
| TypeScript `tsc --noEmit` | 通过 | 静态类型检查 |
| 全库 ESLint（排除生成目录） | 0 error、13 warning，通过 | 11 条原有内部跳转建议、2 条测试变量未使用 |
| 生产 build | 通过 | 首次复查因本轮预览占用 dist 报 EPERM，关闭预览后重跑成功 |
| 10 个回归脚本 | 全部退出码 0 | 原始状态见 artifacts/release-regression-results.json |
| 生命周期回归 | 37 组通过 | 包括实际页面 handlers、双语言四模式、追问上限、IELTS 十题、重复操作、权限/取消/存储异常；音频及供应商模拟 |
| 对抗回归 | 15 组通过 | 畸形请求、请求体限量、跨站、异常 WAV、挂起解码、IP 轮换、缓存损坏、重复追问、上游取消等 |
| 真实追问服务 | 5 次均 200 | 中英文面试与英文演讲；合成文本输入，非真人录音 |
| 真实评分注入用例 | 200，76 分，强制标记未出现 | 单个概念解释合成回答，包含强制 100 分指令；不是普遍安全证明 |
| 本地开发与构建路由 | 首页/IELTS setup 200；无效请求 400、跨站 403 | 构建预览缺服务密钥时友好返回 503，未伪装为生产配置通过 |
| 浏览器窄屏 | 375×667 概念准备、换题、退出正常，无横向溢出 | 未实机、未重新录音；临时视口已恢复、验收标签已关闭 |
| 客户端密钥匹配 | 49 文件、3 配置值、0 命中 | 未对 Git 全历史扫描 |
| git diff --check | 通过 | 有 Windows 行尾提示 |

本轮没有重新跑真人 ASR/SOE 完整链路。此前已记录的真人 IELTS/英文面试验收不等于依赖更新后的重新验收。

### 真实追问抽样

- EN：What made you decide to check the receipt before correcting the total?
- EN：When you found the duplicate row, how did you decide the formula range was the actual cause rather than the receipt?
- 中文：你核对收据时，是怎么判断哪一笔是重复付款的？
- 中文：你请另一位成员确认时，具体是怎么跟他说明这个公式问题的？
- 演讲：If you can't promise it won't happen again, what exactly are you committing to if we agree on a new delivery date?

未见明显长篇套话或一题多问；第二道英文仍可能与前题有语义接近，有限样本不能覆盖全部出题质量。

### 浏览器抽查截图

![375px 概念解释准备页](artifacts/release-concept-375.png)

## 本轮主要修改文件

- 请求安全：`lib/api-request.ts`（新增）、`lib/api-rate-limit.ts`；question / follow-up / scoring / transcription / soe-poc / ielts/score 六类 API route。
- 生命周期与恢复：`lib/audio-to-wav.ts`、`lib/practice-session.ts`、`lib/ielts/questions.ts`、`lib/ielts/score-result.ts`（新增）、`hooks/use-speech-transcription.ts`、`app/practice/page.tsx`、`app/feedback/page.tsx`、`app/ielts/result/page.tsx`。
- 上游取消/提示可信边界：`lib/scoring/scoring-service.ts`、`lib/scoring/prompts/index.ts`。
- 依赖与检查：`package.json`、`package-lock.json`、`.gitignore`、`eslint.config.mjs`、`probe-eclipsay-local.cjs`。
- 回归：`scripts/check-release-adversarial.mjs`（新增）、`scripts/check-training-lifecycle.mjs`、`scripts/check-soe-parallel.mjs`、`scripts/check-framework-library.mjs`。后两项修正测试夹具/旧断言，未放宽业务评分。
- 报告：本文件、`CURRENT_STATUS.md`。

工作区其他既有 UI/录音/英文流程变更不全是本次审查产生，合并前需审阅完整分支差异。

## 下一步最小发布验收

先落实付费接口的入口保护与费用上限，核对 HTTPS 预发布配置。然后用手机完成一段普通英文及一段 IELTS 录音，各验证成功提交、一次断网重试和权限拒绝后恢复；再核对错误日志无密钥、无多余重复付费请求。三项发布门槛通过后再决定合并与公开发布。
