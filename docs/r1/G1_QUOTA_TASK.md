# G1-4 活动任务卡

状态：IN_PROGRESS。基于29ae77c，分支codex/r1-g1-quota；沿用EXECUTION_V2。范围仅G1-4，不发布生产或开始G1-5。

角色：A主协调/runner/package/CI/云迁移；B核心lib/server/quota/client.ts及004_shared_quota.sql；C request.ts身份/六条路由及调用方接入；D scripts/check-quota*、scripts/quota/*测试及独立复核。同文件单一所有者。

入口：question、follow-up、scoring、ielts/score、transcription、soe-poc。现有DeepSeek均非流式；SOE内部WS产物最终JSON。免费题库分支不依赖云配额。

冻结契约：executePaid({actor,kind,idempotencyKey,request,units,run})缓存完整JSON。kind=model/asr/soe；units为可信服务端最大供应商请求预算，整数1..16；IELTS1/2、SOE按段、ASR按有效WAV ceil(seconds/50)，保留原音频上限。所有实际调用数不得超过预算。删除评分自动结构重试；ASR确定性Sentence后端，不在未知结果后自动Flash回退。

日额度（Asia/Shanghai）：登录用户model/asr/soe=30/20/10，游客5/3/2；所有身份共受全局200/100/100约束。是测试环境额度，不是供应商计费精确估算或费用硬保证。超过余额拒绝，不截断材料。

私有共享PG账本通过专用服务端purpose proof授权，DB仅保存proof摘要，匿名JWT或普通用户不可自行settle。proof=HMAC-SHA256(cookieKeyBytes,'eclipsay-quota-capability-v1')。不依赖网关EXECUTE grant。C负责真实会话或加密签名游客凭据，不能从正文或未可信代理header构造用户。

reserved60秒：未开始可安全释放；start持久化running后才发上游。running900秒（兼容旧600秒音频12段最坏转写时间）过期=>unknown，继续占预留预算且同键不能自动重发。start后失败默认unknown，只有明确未执行才释放；成功密文缓存24小时，过期同键也不自动重发。子调用部分成功不得重播整批。客户端每逻辑动作随机key，自动重试保留，显式重练换key；旧客户端缺key可服务器生成新key，但不声称其自动重试已幂等。

必需门槛：Q01余额1双实例>=10异键最多1调用；Q02同键并发/异正文409/跨主隔离；Q03失败/未知/崩溃与预留恢复；Q04六入口全部覆盖；Q05游客篡改/清cookie不能越过全局限额；免费旧流程兼容。真实数据库与计数上游替身，不调用付费供应商。D统一执行，CI承担最终17基线；受影响测试按依赖闭包复验。

检查点：B/C实现已冻结，D统一执行Q01–Q05；类型检查与接入lint已通过。004与005均已在授权测试库应用，SHA分别为c58f30ea038db7b3be27b406614cdc4077fbf1ce4f41ab135c48fd9f75d267f1、92f31ae91e4737dadf7dc7a78518afd304cf9a13158ccac638576d5630999801；gate已配置。下一步根据独立验收修复并提交候选，由同提交CI提供17基线与离线回归。进程、云提交与清理状态以artifacts/g1-quota结果为准。token计数不可用，耗时/构建次数在最终报告如实记录。
