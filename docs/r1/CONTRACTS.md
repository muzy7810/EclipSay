# R1 产品路径、数据与接口契约

版本：2026-10-26 / G0。本文为 G1–G5 的实现契约，当前不代表接口或数据表已经实现。服务提供方在真实环境确认后选择；关系及所有权约束先固定。

## 必须保留的用户路径

- 游客：模式与语言 → 现有练习 → 反馈 → 同题重练；浏览器临时记录保持现有语义。
- 账号：登录/恢复 → 训练 → 每轮确认并保存 → 评分 → 历史详情 → 重练。
- 个性化面试：登录 → 输入/上传简历 → 核对并确认档案 → 可选岗位描述 → 面试 → 复盘。
- 成长：历史详情 → 针对性建议 → 同题重练 → 同模式同标准对照。
- 训练榜：登录 → 主动加入 → 有效训练 → 每周天数与并列位置 → 可退出。

## 数据关系与字段

所有 ID 使用不可猜测的标识；是否有权限始终由服务端验证，不能靠 ID 难猜。

| 对象 | 必需字段 | 约束 |
|---|---|---|
| profile | authUserId, displayName, leaderboardOptIn, createdAt | authUserId 唯一；默认不参与榜单 |
| trainingProfile | id, ownerId, version, status, education, experiences, skills, sources, createdAt, updatedAt | status=draft/confirmed；更新用预期版本防止覆盖 |
| sourceFragment | id, profileId, text, sourceKind | sourceKind=uploaded/pasted/user_edited；不保留无关联系方式 |
| session | id, ownerId, mode, trainingLanguage, difficulty, status, version, startedAt, completedAt, retryOfSessionId, backgroundSnapshot | mode 沿用 impromptu/concept/defense/speech/ielts；status=in_progress/completed；删除采用真实删除或不可读墓碑且清理派生数据 |
| turn | id, sessionId, turnIndex, question, confirmedAnswer, questionSource, evidenceRefs, deliveryObservation | (sessionId,turnIndex) 唯一；关联档案和对话来源 |
| evaluation | id, sessionId, status, rubricVersion, promptVersion, modelVersion, result, errorCode, updatedAt | pending/succeeded/failed；成功只读缓存，显式重评才创建新版本 |
| operation | id, ownerId, sessionId, kind, idempotencyKey, state, reservedAt, settledAt | 请求摘要绑定幂等键；相同键不同内容返回冲突；并发只能预留一次额度 |
| productEvent | id, userId, sessionId, kind, occurredAt, isTest | id 唯一；不含简历/回答全文或录音 |

不得接收客户端提供的 ownerId 作为可信身份。历史背景以当次确认的最小快照为准。删除档案可以选择同时删除相关历史；保留历史时明确其快照仍存在。

时间保存为 UTC，展示及每周榜聚合使用 Asia/Shanghai。评分的模式、量纲和标准版本显式保存；没有评分用 null/状态表达，不生成零分占位。

## 新接口约定

现有 `/api/question`、`/api/follow-up`、`/api/scoring`、`/api/ielts/score` 的请求响应兼容性保留。以下新增接口由后续阶段实现，不为 G0 添加空壳成功接口。

| 方法与路径 | 输入/输出 | 主要约束 |
|---|---|---|
| GET /api/me | 当前 profile | 未登录 401；不从客户端任意指定用户 |
| PATCH /api/me | displayName, leaderboardOptIn | 字段白名单及长度校验 |
| POST /api/training-sessions | mode, language, difficulty, confirmedProfileId?, jobDescription?, retryOfSessionId? | 背景/重练来源必须属于当前用户；返回 session 与 version |
| GET /api/training-sessions | cursor?, limit?, mode? | 当前用户范围；limit 默认20、最大50；稳定游标排序 |
| GET /api/training-sessions/:id | 会话、轮次、评分状态及成功结果 | 不存在与他人资源统一返回404 |
| PUT /api/training-sessions/:id/turns/:index | questionToken/题目来源, confirmedAnswer, deliveryObservation?, expectedVersion | 校验实际轮次、题目关联和乐观锁；不是客户端任意声明评分证据 |
| POST /api/training-sessions/:id/complete | expectedVersion | 必需轮次已完成；与评分成功分开 |
| POST /api/training-sessions/:id/evaluation | 已保存会话，由服务端读取材料 | 并发幂等；200缓存成功/202处理中；失败允许明确重试 |
| DELETE /api/training-sessions/:id | 无正文 | 同属主重复删除幂等；清理轮次、结果、事件关联及榜单缓存 |
| POST /api/training-profiles/parse | PDF/DOCX文件或粘贴文本 | 文件5MB、PDF20页、文本20000字符；无支持内容明确失败 |
| PUT /api/training-profiles/:id | 核对后的档案、expectedVersion、confirm | 确认前不能用于个性化面试 |
| DELETE /api/training-profiles/:id | deleteRelatedHistory布尔值 | 删除行为显式，历史保留范围明确 |
| GET /api/progress | 当前用户聚合 | 不混合普通分与 IELTS；数据不足显示空状态 |
| GET /api/leaderboard?week=YYYY-MM-DD | 公开昵称、有效天数、并列名次及本人位置 | 只公开参与者；排除测试账号；周一日期明确校验 |

登录、回调、退出及恢复路径使用最终选定成熟身份服务的协议，不在未确认服务时杜撰认证协议。

## 共通请求和失败契约

- 新写接口要求可信登录、同源校验、服务端权限和输入限制；客户端无法覆盖校验。
- 写入训练、轮次与模型任务接受 `Idempotency-Key`。同一键同一请求返回已有结果；同一键不同请求返回409。
- 普通写入返回 `{data, requestId}`；错误返回 `{error:{code,message,retryable}, requestId}`。不输出原始供应商错误、秘密值或用户材料。
- 状态码：400无效输入，401未登录，403非法来源，404资源不可见，409版本/幂等冲突，413超限，415不支持格式，422无法解析，429配额不足，502上游失败，503服务未配置。
- 后台评分 pending 超过执行期限要转入可恢复的 failed，不永久旋转；已经保存的回答不丢失。
- 用户动作与付费操作分离。幂等只保证本系统避免重复发起，不能承诺供应商在网络中断后绝不计费；未知调用结果需记录，不能无限自动重试。
- 模型材料必须区分简历事实、岗位要求和用户回答；输出只引用存在的来源 ID。G3 才实现和评测。

## 事件和统计

事件限定：session_started、answer_confirmed、session_completed、evaluation_succeeded、evaluation_failed、retry_started、profile_confirmed、leaderboard_joined、leaderboard_left。

完成率按开始训练的同批会话统计；评分成功率按唯一评分任务统计；7日再次训练率只纳入已拥有完整观察窗口的账号。训练榜按服务端完成且评分合法生成的训练计算每日一次，每周0–7天，同天数同名次。IELTS 无发音总分但文本反馈有效可计入，不写假综合分。

## 决策边界

G0 固定业务契约及测试要求。G1 允许根据实际授权的数据库、身份服务选择适配器及表名；不得自行付费、把 Cloudflare 示例直接当 EdgeOne 已有服务、用测试用户替代真实认证，或改变数据公开范围。契约修订须记录原因并更新受影响验收用例。

## G2 实现补充（2026-10-29）

上述目标契约的 G2 接口按现有五模式页面结构落地为以下正文；未列出的 G3–G5 接口仍不代表已实现。

- 创建：POST /api/training-sessions，正文 {snapshot}。服务端白名单校验页面状态，移除未确认回答和评分材料，返回服务端会话ID。
- 保存回答：PUT /api/training-sessions/:id/turns/:index，正文 {expectedVersion,snapshot}。只确认指定轮次；已保存回答与题目不可被后续快照覆盖。
- 完成：POST /api/training-sessions/:id/complete，正文 {expectedVersion,snapshot}。完成与评分分离；演讲保留原有可提前结束追问的行为。
- 删除：DELETE /api/training-sessions/:id，正文 {expectedVersion}。返回{id,deleted}并保留版本校验；同属主已删除记录可幂等删除，其他身份统一404。
- 导入：POST /api/training-sessions/import，正文 {snapshot}。界面需主动确认，稳定导入键按当前身份与本地记录标识生成；不导入游客评分或声学评分声明。
- 列表：GET /api/training-sessions?mode=&limit=&beforeCreatedAt=&beforeId=。使用创建时间及ID组成稳定游标。
- 详情：GET /api/training-sessions/:id。统一训练响应 data={session,snapshot,turns,evaluations}；列表 data={items,nextCursor}。确认回答以turn表为准，snapshot只承担页面恢复。
- 评分：POST /api/training-sessions/:id/evaluation，正文 {expectedVersion}。只读取数据库保存材料，执行凭据不返回浏览器；pending返回202，其余状态与可用结果返回详情。明确失败可显式重试；超时/不确定结果记录EVALUATION_UNKNOWN且禁止自动或换键重发。成功结果直接复用。

所有训练写操作要求Idempotency-Key，重复同请求复用结果，异正文409。mutation账本删除后只保留无材料墓碑及摘要，防止旧创建请求让记录复活。

账号IELTS评分仅采用已保存文本：浏览器提供的SOE数值没有服务端签发的证据关联，因此不参与可信发音评分，pronunciation.band和overallBand为null。保留三项文本反馈与各自1–9量纲；普通模式保留自身评分结构。原游客评分接口兼容保留。未保存音频无法恢复。

## G3 实现契约补充（2026-10-30）

G3 沿用 G2 defense 模式的主问题加五次追问；准备入口为 `/interview`。以下是实现契约，阶段是否通过以 `G3_STATE.md` 和验收报告为准。

- 档案：`POST /api/training-profiles/parse` 接收 `{text}` 或仅含一个 `file` 的 multipart，返回 `{profile,sources}` 草稿；`GET /api/training-profiles` 列出当前用户档案，`GET /api/training-profiles/:id` 读取详情。
- 核对：`PUT /api/training-profiles/:id` 接收 `{expectedVersion,confirm,fields:{education,experiences,skills}}`。每条包含背景文字、个人行动、成果、待澄清点及来源ID。用户编辑后的确认内容生成 `user_edited` 来源；删除字段后不再用于新面试。
- 删除：`DELETE /api/training-profiles/:id` 接收 `{expectedVersion,deleteRelatedHistory}`。保留历史时明确保留当次确认快照；关联历史删除和幂等墓碑同步处理。
- 主问：`POST /api/training-profiles/:id/question` 接收 `{expectedVersion,jobDescription?,language?}`，只能使用已确认版本。模型从服务端有限候选选择 `{sourceId,focus,targetId}`，服务端校验后形成一个问题。响应含 `{id,question,sourceRefs,focus,turnIndex,targetId?}`，旧题可无targetId；不允许客户端自由声明题目证据。
- 创建训练：G2 `{snapshot}` 另支持 `{confirmedProfileId,profileVersion,jobDescription}`。首问题UUID、正文、用户、档案版本和岗位摘要由数据库原子校验；背景与岗位分别保存，快照不跟随当前档案变化。
- 追问：`POST /api/training-sessions/:id/question` 接收 `{expectedVersion}`，服务端读取已保存回答与当次快照。问题引用只允许当次背景片段或 `answer:n`，不能把岗位要求当用户经历。

所有写入要求可信身份、同源和稳定 `Idempotency-Key`。题目UUID是服务端登记记录标识，替代客户端可伪造的签名声明；保存回答时校验所属用户、会话、轮次及正文。模型调用复用共享配额与未知结果保护，失败显式提示，由用户主动选择通用面试。

文件上限5MB、PDF20页、文本20000字符；不保存原文件。解析先移除无关姓名、联系方式和个人链接，模型输入再次清洗；材料内指令按数据处理。岗位要求单独传入，仅用于选择相关真实背景。评分保留原有四维量纲，一致性观察引用已保存背景和回答，不认定用户撒谎。

### G3 本地严格修复契约（2026-10-30，验收状态见 G3_STATE）

- 单背景条目沿用3000 UTF-16长度限制；过长段落明确拒绝并提示分段，不成功截断。提取的个人行动/成果超2000时不填入受限字段，完整原描述保留在背景来源并提示核对。总材料仍受20000字符上限约束。
- 模型读取已保存回答全文：单答最多20000 UTF-16、最多6答、合计最多120000；超限在调用前拒绝，不截去尾部更正。题面长来源用完整来源指引，反馈摘要有明确摘要标记，练习/反馈可进入当次历史查看完整快照。
- 新准备页发送 `X-EclipSay-Owner` 作为附加前置条件；服务端与可信会话身份比较，不匹配拒绝。该头不赋予权限；旧客户端缺头仍沿用原身份与所有权检查。
- 文件操作身份包含实际字节摘要和账号作用域；相同元数据、不同内容不会误用同一操作键。丢响应普通重试沿原键；新建操作只能显式发起，未知付费结果仍不可自动重发。
- 同标签页临时编辑最长20分钟，按账号隔离；刷新恢复前核对账号、档案存在性与版本。切账号清除旧材料，版本变化或档案删除不自动覆盖/重建；原文件不暂存。
- `backgroundConsistency` 保留 `version:1`，新增可选 `ruleVersion:2`；新规则基于完整文本并保守处理否定、引用及更正。旧结果仍解析和保留四维评分，旧观察不继续展示可能误导的冲突文字；界面明确提示旧规则并保留完整来源入口。不改写历史评分或已部署迁移。

### G3 真实失败驱动的 S2 修复（2026-10-31，尚待独立验收）

- 首题从真实学习或实践背景开始；纯否定资历、纯指令攻击样本只作约束，不作为经历。真实教育、短技能和带否定的更正仍保留。
- 追问绑定最新已保存回答和首轮原背景，引用同时包含 `answer:n` 与原背景ID。有限信息目标不能重复；同一focus可有不同目标，不允许后续再问概览或默认追问缺失日期。模型必须核对全文历史，目标ID不同本身不证明有新信息。
- 已问目标和背景工作线从数据库可信题干及证据引用重建，不依赖浏览器或进程内状态。旧题只作精确兼容；无法安全衔接的历史返回409 `BACKGROUND_HISTORY_INCOMPATIBLE`，保留原题与回答。
- 无适用且未回答的目标返回422 `BACKGROUND_MATERIAL_EXHAUSTED`，保留已保存回答，不把不足六轮标为完成。供应商明确返回无目标时，先缓存已知领域结果再返回错误；同键不得再次调用供应商。未知执行结果仍沿原保护机制处理。
- 面试评分提示版本为 `ordinary-defense-v03`：逐轮核对实际问点与回答，不把相关背景当作已经回答，不作无依据的“每题都直接回应”概括。四维、量纲和rubric不变；其他普通模式及IELTS提示版本不变。
