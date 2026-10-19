# 最小发布验收记录

日期：2026-10-15。对象：本地 `codex/v0.2` 工作区的正式构建。

## 当前结论

**本地构建与真实服务链路通过；完整发布验收尚未通过。**

尚缺当前版本的 HTTPS 预发布环境、云端入口/费用限额确认和手机实机验收。本轮没有提交、合并、推送、部署或覆盖旧站，没有修改密钥、权限策略、评分标准或 UI。

## 已执行

### 1. 旧站只读核对

- `https://eclipsay.zaneclipse.com/`：HTTP 200。
- `https://eclipsay.zaneclipse.com/ielts/setup`：HTTP 404。
- 响应头 `server: edgeone makers`，存在 EdgeOne 响应头。只能据此确认入口来自 EdgeOne，无法仅凭响应头确定后台项目配置或函数运行时。
- 未对旧站发起付费 API 测试或压力测试。旧站没有当前 IELTS 入口，不能替代当前版本的发布验收。
- 腾讯云控制台重定向至登录页，暂时无法读取项目部署、环境绑定、防刷与费用限制。已请用户登录并提供实际项目页面链接或截图，不要求发送密钥。

### 2. 正式构建 + 真实服务

使用本地回环地址 `127.0.0.1:8787` 的 Wrangler/Workers 运行正式构建；通过绝对路径读取现有 `.env.local`，未复制或更改密钥。使用原有 **22.115 秒合成英文 WAV**，未重新上传历史真人录音。

最后一次的 7 项检查全部通过：

| 检查 | 结果 |
| --- | --- |
| 首页、通用练习/结果、IELTS 设置/练习/结果六个页面 | 均 HTTP 200；这是服务端路由检查，不等于浏览器全流程 |
| 非法 JSON、跨站请求、空音频 | 分别 400 / 403 / 422，未发起对应付费评测 |
| 英文概念词库 | HTTP 200 |
| 合成英文真实识别 | HTTP 200，56 个英文词，返回 word 时间信息 |
| 同一音频真实发音评测 | HTTP 200，保存完整原始消息；整体准确度 86.48、流利度 0.9824、词数组 56 项 |
| 普通英文评分 | HTTP 200，四维完整、78/100 |
| IELTS 评分 | HTTP 200，四项 6.0 / 6.0 / 6.0 / 7.0，综合 6.5，发音可评估 |

题目为 “Do you think public libraries are still important?”，与合成录音中的图书馆回答相符。先前排查时使用不匹配题目所得到的低分，不用于评价评分质量。上述结果仅证明当前服务契约和输出可用，不能作为评分校准或真人效果验证。

原始结果：`artifacts/minimal-release-live.json`。正式构建时间也保存在其中。运行期间的日志与本地已识别密钥值精确匹配 0 命中，保存前另做脱敏。

最后一次测得：识别约 0.68 秒，发音约 6.15 秒，普通评分约 4.77 秒，IELTS 评分约 3.02 秒。多次复用了同一段合成音频，可能受缓存影响；不是新鲜手机录音的延迟指标，也不是 P95 或 SLA。

### 3. 发现并修复的评分阻塞

真实测试中，普通评分曾连续输出额外的 `dimensions[].dependencies`、`dimensionNote` 字段，两次严格校验失败，API 返回 502。原来第二次重试只是重复同一请求，没有告知模型校验失败原因。

最小修复：在既有第二次重试中加入原 JSON 与实际校验错误，要求仅修正结构、不新增字段、不为修正结构改分。

- 仍保留严格 schema 校验，未吞掉未知字段。
- 仍最多两次模型请求，沿用原有总超时与取消信号。
- 不改变评分规则、维度、分数范围或总分计算。
- 回归证明：一次额外字段可在第二次纠正；两次均非法仍返回失败，不能无限重试或伪造评分。
- 修复后重建，并重新跑完整七项真实服务检查，最终全部通过。原失败记录保存在 `artifacts/minimal-release-before-json-repair.json`。

### 4. 本地工具问题与验收边界

- Wrangler 的 env-file 相对路径以构建配置目录为基准，最初脚本未读到根目录配置。测试脚本改用绝对路径后真实服务成功；未修改环境文件。
- 本地 Wrangler 预览代理初始化时出现过 “Your worker restarted mid-request” 503。已根据 Wrangler `ProxyWorker.js` 确认为本地代理切换期间的错误。只针对这个**精确错误**重试最多两次无效空音频探测；每次记录在报告的 `emulatorStartupRestarts` 中。没有自动重试真实付费测试，也没有把应用的配置缺失 503 当成通过。正式托管环境仍需独立验收。
- 临时 Workers 进程测试结束后关闭；原有回环开发服务 5173 保留，没有重新开放局域网代理。

### 5. 最终静态与模拟检查

- TypeScript：通过。
- 正式 build：通过，日志 `artifacts/minimal-release-build.log`。
- 全库 Lint：0 error、13 warning，沿用现有内部跳转与测试变量提示。
- 生命周期：37 组模拟回归通过（真实页面 handlers，模拟麦克风/网络/服务）。
- 对抗检查：15 组通过。
- 评分校验与新增结构纠错重试回归：通过。
- **未重新完成手机或浏览器真人录音全流程**；不能把上述真实 HTTP 服务测试视为真人验收。

## 还需要完成的发布门槛

| 项目 | 状态 | 通过条件 |
| --- | --- | --- |
| 当前版本 HTTPS 预发布 | 待提供实际项目权限/入口 | 在独立预览环境部署本次构建，核对服务端变量；不覆盖旧站 |
| 付费接口防刷 | 未验证云端 | 确认实际入口的跨实例限流或访问控制；当前进程内存限流不等于分布式配额 |
| 费用限制 | 未验证云端 | 确认服务商实际可执行的额度/停用控制；预算告警不能当作自动费用上限 |
| 手机普通英文 | 未实测 | 20–30 秒录音→转写复核→确认→评分→结果页；无重复录音/提交 |
| 手机 IELTS | 未实测 | Part 3 30–45 秒自然英语→分析→确认→四维与综合结果；无残留加载 |
| 手机异常恢复 | 未实测 | 权限拒绝后重新授权、真实断网后手动重试、切后台/锁屏后状态和资源正确 |

### 手机验收记录方式

每项记录设备/浏览器、状态变化、是否成功、等待秒数和错误截图。先测成功流程，再测权限和断网；断网测试须同时确认蜂窝数据没有替代 Wi-Fi。未确认的内存录音刷新后可能丢失，不把重新进入页面视为录音恢复。

## 新增与修改文件

- `scripts/check-minimal-release.mjs`：独立的本地正式构建验收脚本；默认真实调用既有服务，会消耗少量接口额度。需要已存在的本地合成音频 `artifacts/english-flow-synthetic.wav`；不属于清洁克隆的零配置 CI。
- `lib/scoring/scoring-service.ts`：仅增强已有非法结构纠错重试。
- `scripts/check-scoring-validation.mjs`：覆盖纠错后成功和连续失败，维持严格校验。
- 本文件及 `CURRENT_STATUS.md`：更新验收事实和剩余门槛。

本地重新检查（在项目根目录、Node 可用时）：

```text
node scripts/check-minimal-release.mjs --preflight-only
node scripts/check-minimal-release.mjs
```

下一步：登录腾讯云，打开实际部署 EclipSay 的项目，确认可用的隔离预览发布入口、服务端环境绑定和防刷配置，再准备手机验收地址。当前仍不执行 main 合并或正式发布。

## 2026-10-16：腾讯云只读核对结果

以下控制台数据来自 2026-10-15 登录后的实际页面读取；2026-10-16 继续检查时浏览器连接已无可读取标签页，未重新核验云端状态。

### 已确认的线上配置

- 平台：腾讯云 EdgeOne Makers，免费版；项目 `eclipsay-v01`。
- 域名：`https://eclipsay.zaneclipse.com`；全球可用区（不含中国大陆）。
- 仓库：`muzy7810/EclipSay-v0.1`；生产分支 `main`，生产自动部署开启。
- 最近线上更新：2026-09-19 12:31:15；提交 `98a9cb407287ee9df44e2841650126e22251d1d8`。
- 构建：Next 预设，根目录 `./`，安装 `npm install`，编译 `npx next build`，输出 `.next`；Node 22.11.0。
- 预览环境：匹配所有未分配环境的分支，自动部署关闭，域名栏为空。尚未确认任何当前版本的 HTTPS 预发布部署。
- 已配置的环境变量名：DEEPSEEK_API_KEY、DEEPSEEK_BASE_URL、DEEPSEEK_MODEL、TENCENT_ASR_APP_ID、TENCENT_ASR_SECRET_ID、TENCENT_ASR_SECRET_KEY、TENCENT_ASR_ENGINE，均为全部环境。值始终保持遮罩，未读取或比较密钥值。
- 页面变量列表没有 TENCENT_SOE_POC_ENABLED。当前代码要求该值为 1 才启用发音评测，因此预览发布时必须核对；不能只因 ASR 变量存在就认为 IELTS 发音链路已具备部署条件。

### 实际防护与剩余风险

- 自适应频控开启：每个访问者 2000 次 / 5 秒，自适应宽松，JavaScript 挑战。
- 精准速率限制 0/1、自定义规则 0/4，均无规则。
- 人机校验页未开启，平台默认 DDoS 防护开启。
- 控制台明确提示：只有自定义域名支持独立安全规则；项目域名和部署域名仅适用平台默认规则。因此预览域名不能自动视为继承自定义域名的防刷策略。
- 上述宽松频控不能证明付费 API 的成本保护已通过验收。预算告警、ASR/SOE/模型服务硬额度或自动停用控制本轮未确认。

### 当前代码与云端的兼容性阻塞

- package.json 要求 Node >=22.13.0；云端 22.11.0 不满足要求。
- 本地 `npm run build` 经 scripts/run-framework.mjs 调用 vinext，Vite 配置使用 @cloudflare/vite-plugin，验收产物为 dist/server/wrangler.json 对应的 Workers 构建。
- 云端目前直接执行 next build 并部署 .next；这不是本地已经验收的同一种构建。不能直接把 dist/server 当作 EdgeOne 可用产物，也不能仅替换编译命令就宣称兼容。
- 尚未验证当前代码的标准 Next 构建及 EdgeOne 运行时，不能断言 EdgeOne 不支持当前应用；需要独立兼容性验收。

### 最小后续顺序（尚未执行）

1. 保留旧生产部署，先本地验证当前代码的标准 Next 构建和服务接口兼容性，保留已通过的 vinext 构建路径。
2. 确认兼容后，为 codex/v0.2 的明确提交准备隔离预览部署；核对 Node 版本、服务端环境变量和发音启用开关。不得直接推送 main，因为生产自动部署已开启。
3. 在实际预览入口落实访问限制或跨实例 API 防刷及费用控制，再允许公开访问付费接口。
4. 获得当前版本 HTTPS 地址后，完成手机真实录音、断网、权限拒绝和切后台验收。

本轮只读取云端配置并补充文档，没有修改业务代码、密钥、云端设置，没有合并、推送或部署。

### 2026-10-16 本地标准 Next 补充验证

- 直接执行 `node node_modules/next/dist/bin/next build`：退出码 0；编译、TypeScript、14 个静态页面生成通过。日志 artifacts/release-next-compat-build.log。
- 构建后恢复 tsconfig.json、next-env.d.ts 的原始字节，未将 Next 自动调整混入现有配置。
- 临时以 127.0.0.1:8790 启动标准 Next production server；六个页面均 HTTP 200。测试结束后已停止这个临时服务。
- 外站 Origin 被 403 拒绝，符合预期；但本地真实同源 Origin http://127.0.0.1:8790 也被 403 拒绝。改用 http://localhost:8790 时，无效 JSON 得到预期的 400。
- 触发位置 lib/api-request.ts 的 rejectCrossSiteRequest：Origin 与 new URL(request.url).origin 直接比较。在标准 Next 的本次启动配置中，实际请求地址与框架提供的 Request URL 来源存在差异；这是实测兼容性阻塞，不能以构建通过替代接口验收。
- 尚未检查 EdgeOne 转发后的 Request URL 是否也触发此条件；不能断言生产一定失败，也不能移除来源校验或无条件信任可伪造的转发头来绕过。
- 本轮这组检查未调用任何付费服务。原始页面/参数探测记录 artifacts/release-next-compat-http.json，保留其中同源失败记录，不写成全部通过。
- 结论：标准 Next 构建可行；请求来源校验兼容性仍需最小修复和验证，之后才能执行隔离的 EdgeOne 预发布验收。

### 2026-10-16 同源校验最小修复与回归（覆盖上文未修复状态）

- 修改 lib/api-request.ts：有 Host 时将浏览器 Origin 与 HTTP authority 比较，解决 Next 内部监听地址与外部地址不一致；无 Host 的合成 Request 保留 Request.url 回退。允许 HTTPS 在代理终止后进入内部 HTTP；拒绝 HTTPS 请求上的 HTTP 来源降级。
- 保留 cross-site Fetch Metadata 拒绝；拒绝不同域名、端口、无效 Host、opaque/non-HTTP Origin、带路径 Origin。不信任 Forwarded / X-Forwarded-Host / X-Forwarded-Proto 来放行请求。
- 这是浏览器跨站请求保护，不是用户认证或防刷机制。代理必须保留原始 Host；EdgeOne 若重写 Host，需要根据实际行为单独处理，不能无条件信任外部转发头。
- scripts/check-release-adversarial.mjs 新增 15 个来源场景；共 16 组检查通过，未调用真实付费服务。
- 标准 Next build、TypeScript、两个修改代码文件 lint 均通过。真实 Next production HTTP 共 18 项通过，包含六个页面、四个 JSON API 的同源/跨站验证、HTTPS 代理和伪造转发头、两个录音接口的空上传拒绝。400/422 表示已进入输入校验，不代表音频评测成功。
- 代理测试使用 node:http 明确发送 Host；最初 Node fetch 自定义 Host 未按预期生效，且 transcription 空上传实际契约为 400，初始失败记录保存在 artifacts/release-next-origin-http-initial.json，未删除。纠正测试夹具后全通过的记录为 artifacts/release-next-origin-http.json。
- 原有 vinext build 通过；正式 Workers 预检三组通过（六个页面、输入/跨站防护、本地概念题库）。本轮没有重复调用付费模型或语音服务。
- 临时 8790 标准 Next 服务和 Workers 预检进程均已关闭；未修改录音、评分、UI、密钥、云端配置。

### 下一次 EdgeOne 隔离预发布配置清单（待执行）

- 代码：codex/v0.2 的完整待发布提交；不能推送 main 来试部署，因为当前生产自动部署开启。当前工作区还有较多未提交内容，需先核对并形成明确提交。
- 构建：沿用 Next 预设 / npx next build / .next；本地标准构建现已验证。不向 EdgeOne 上传 Workers 产物。
- Node：选择平台可用且满足 >=22.13.0 的版本；云端原 22.11.0 必须调整后再构建。
- 变量：保留既有服务端变量，独立核对预览生效范围；补齐 TENCENT_SOE_POC_ENABLED=1。SOE AppID/权限与 ASR 密钥复用是否适用于云端配置仍需真实验证，不能假设遮罩值与本地一致。
- 入口：生成独立 HTTPS 预览，先落实访问保护；项目/部署域名无法定制现有自定义域名规则，不能把默认防护当作已完成付费 API 保护。
- 验收：核对 EdgeOne 外部 Host 行为、服务环境变量、ASR/SOE/评分完整链路、费用约束，再做手机录音和异常恢复。标准 Next 本地通过不代替 EdgeOne 或手机实测。

本轮修改文件：lib/api-request.ts、scripts/check-release-adversarial.mjs、MINIMAL_RELEASE_ACCEPTANCE.md、CURRENT_STATUS.md。仍未提交、推送、合并或部署。

## 2026-10-16 预发布快照准备

- 在 codex/v0.2 保存当前待发布工作区快照，包含此前 UI、英文流程、发布修复及验收文档；并非全部由本轮编写。
- 待提交候选为 57 个文件、约 1 MB；扫描当前配置的 3 个密钥值无命中，未发现私钥或 AKID 格式内容。扫描仅覆盖本次候选，不等于 Git 历史审计或通用秘密检测。
- .env.local、artifacts 下录音/转写/原始服务响应及本地运行目录不进入提交。
- 本轮仅创建本地提交，不向任何远端推送、不更新 main、不触发部署。
- 文件摘要清单保存在被忽略的 artifacts/release-candidate-manifest.json，提交标识在 artifacts/release-candidate-snapshot.json。
- 当前浏览器连接没有腾讯云标签页，等待用户重新打开项目控制台，以便核对并准备隔离预览。

## 2026-10-16 当前快照已部署到隔离预览

- 经用户明确批准，将 c75e1d9 推送 GitHub codex/v0.2 后，手动创建 EdgeOne 预览部署 dp3h0cf76obz；未操作 main 或正式域名。
- 云端状态成功，构建用时 96 秒，Node 22.21.1 / Next 16.3.8；编译、TypeScript、14 个静态页面生成通过。
- 预览域名 eclipsay-v01-dp3h0cf76obz.edgeone.dev；平台生成携带校验参数的 3 小时链接。临时参数不保存到仓库文档。
- 实际浏览器：首页加载成功。由首页点击 IELTS 后出现 ERR_CONNECTION_CLOSED；新标签直接使用带有效校验参数的 /ielts/setup 地址，页面加载成功。
- 首页使用 window.location.assign('/ielts/setup')，不保留预览查询参数。该行为与临时预览访问差异一致，但还未隔离网络/平台校验的影响，不能宣称已证明根因，也不能声称完整流程通过。
- 云端尚未添加 TENCENT_SOE_POC_ENABLED=1；当前部署仍沿用原服务配置。不得把当前页面可访问视为发音评测已验证。
- 本轮未修改密钥、评分、UI 或录音逻辑，未调用云端付费接口，未进行真人录音。仍需稳定的预览入口、仅预览启用发音、接口和手机验收。

## 2026-10-16 预览发音配置与稳定域名准备

- 按用户“处理”指令，新增服务端变量 TENCENT_SOE_POC_ENABLED=1，表单移除生产范围；保存后变量列表实际显示“预览”。未修改既有共享密钥、AppID 或生产变量。
- 重新部署相同提交 c75e1d9，预览部署 dpn4gix39cix 状态成功，用时 131 秒。域名 eclipsay-v01-dpn4gix39cix.edgeone.dev，仍受默认临时预览规则约束。
- 这确认了控制台配置和部署完成，尚未用本次云端部署完成真人录音/发音调用；不能将开关保存写成 SOE 实测成功。
- 域名管理确认仅正式域名 eclipsay.zaneclipse.com 关联生产，无预览自定义域名。已准备 eclipsay-preview.zaneclipse.com → 预览的表单；公开 DNS 查询为名称不存在；尚未提交绑定、DNS 或证书申请，等待用户确认新增公网入口。
- 预览跳转失败仍未正式判定解决。此前带参数直达成功，首页无参数跳转曾 ERR_CONNECTION_CLOSED；临时域名访问限制与网络因素尚未完全隔离。优先用独立预览域名验证，不为临时校验重写业务导航。
- 腾讯官方构建指南明确：环境变量可限定生效范围，变更只用于新部署；共享范围变量修改会影响其他环境。参考 https://cloud.tencent.com/document/product/1552/127392 。
- 官方域名指南入口 https://cloud.tencent.com/document/product/1552/127403 ；后续须同时验证预览域名的访问限制、付费接口保护与手机流程，不能仅绑定域名就放行发布。
- 本轮只修改云端预览配置与本地验收文档；无业务代码、密钥、main 或正式站变更。

## 2026-10-16 正式上线（按用户直接发布指令）

- 用户明确取消继续折腾预览，要求直接发布到原网站。未创建 eclipsay-preview.zaneclipse.com，未新增 DNS 记录。
- 已将 TENCENT_SOE_POC_ENABLED=1 的生效范围扩展为全部环境（生产+预览），列表确认保存成功；AppID、SecretId、SecretKey 保持原样。
- main 从 98a9cb4 快进至 c75e1d99f40930db6ec01ea657d2a5412d3af121，未 force push。正式自动部署 dpvxspjrzm0x 成功，用时 155 秒。
- 正式地址 https://eclipsay.zaneclipse.com 。旧版生产部署 dpiysxeo1c35 / 98a9cb4 保留，可作为回滚目标。
- 命令行直连 GitHub/预览超时；读取电脑已有系统代理后，仅在本次 Git 命令及测试进程中使用 127.0.0.1:7890，未更改系统代理或关闭证书验证。
- 临时预览 API 带参数仍被 EdgeOne 返回 401，尚未到达应用服务；改在用户授权的正式域名进行发布验证，不再依赖临时预览机制。

### 实际正式服务检查

- 六个页面 /、/practice、/feedback、/ielts/setup、/ielts/practice、/ielts/result：均 HTTP 200。
- 同源无效 JSON：400；跨站 Origin：403，来源防护保留。
- 现有 22.115 秒合成英文 WAV：腾讯 ASR 200（约4.22秒，词级时间数据），SOE 200（约8.41秒，56词，PronAccuracy约86.48、PronFluency约0.9824），普通评分200（约6.42秒），IELTS评分200（约4.30秒，四项均7.0/综合7.0）。这只验证本轮请求成功，不能代表评分校准或时延P95。
- 已保存完整原始数据至被忽略的 artifacts/production-release-smoke.json；未使用个人录音、未把原始返回提交 Git。
- 实际浏览器：首页点击 IELTS → 设置页成功；选择 Part2 → 抽题 → Cue Card与60秒准备倒计时成功；已返回设置页结束测试，没有接受新的麦克风权限请求，也未进行真人录音。
- 原默认预览域名的跳转失败未在正式域名复现；未为临时校验更改业务导航。

### 最小上线保护与剩余边界

- 新增 EdgeOne 精准速率限制：规则 EclipSay API rate limit，ID 2181175020；仅正式域名 /api/* 通配符路径，按客户端IP计数，10秒内超过10次触发拦截30秒（当前套餐界面最大30秒）。规则已保存，配额显示1/1；未通过主动触发大量请求来验证拦截，正常服务检查发生于保存之前。
- 保留应用层现有限流。上述规则不等于用户认证、跨IP总费用硬上限或完整防刷保障；费用硬额度仍未验证，不声称零风险。
- 手机真实麦克风、权限拒绝、断网、切后台/锁屏仍未完成真人全流程验收；不得把合成音频HTTP检查写成手机验收通过。
- 本轮生产发布未修改评分逻辑、题库、UI或录音业务代码。部署版本仍为c75e1d9，后续文档更新尚未部署。

补充：边缘规则保存后，正式 /api/question 的概念抽题请求实测200并返回题目；已将正式网站停留在首页。未主动触发高频拦截测试。
