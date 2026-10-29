# G1-5 活动任务卡

状态：PASS。2026-10-29；分支codex/r1-g1-backup，依赖02595476771450bec28ef806704b7818bbffed84。范围仅测试环境应用数据备份/隔离恢复，不发布生产、不修改云原表、不增加云费用。

A：范围、固定Docker恢复传输、管理CLI、私钥ACL、package/CI、文档和交付；B：scripts/backup/core.mjs；D：check-backup-foundation/live.mjs和独立复核。C本批不启用。同文件单一所有者，真实Docker/云夹具串行由D执行。

备份对象：eclipsay_data八表及eclipsay_quota_private四表；迁移002..005账本；001..005源码摘要；结构/约束/索引/触发器/RLS/ACL/函数签名。固定授权Env上海PG17。单条SELECT同一MVCC语句快照，行保存原始JSON文本避免bigint精度损失。AES-256-GCM、独立32字节备份key；密文/私钥分目录且Git忽略，Windows私钥仅当前用户SID可读写。不备份供应商auth.users/密码、BFF会话和恢复屏障；恢复后全部重新登录。密文最大4MiB，超限失败，不截断。

恢复目标：固定本机Docker socket、专属label与digest的PG17容器；none网络、无端口/卷、tmpfs；仅本进程新建并标记的eclipsay_restore_<16hex>空库。禁止云恢复、非空覆盖、随意指定目标；auth.uid仅局部依赖stub。导入一个事务内先比较原始数据/ledger/catalog，再将reserved/running业务/计费操作转unknown保留预算，旧成功缓存/未知键不自动重放。失败整笔回滚；清理仅自身DB/容器。

验收：B01加密往返、wrongkey/tamper/version/上限；B02迁移/表集合/manifest/大整数及dollar-tag文本；B03云只读快照→真实PG17空库恢复，12表/hash及catalog严格一致；B04两owner关联、权限、bigint CAS、未知/进行中预算保护；B05中途FK故障回滚、重试恢复、非空/重复恢复/非本地/非本进程库拒绝；B06资源清理、敏感信息不出报告。CI统一17基线+既有离线+backup离线，本地不重复应用构建。

检查点：D离线11组、真实恢复8组通过，6个临时库及容器均清理，实际依赖摘要前后相同；管理CLI create/drill实跑通过，lint零错误。候选6044dc49dc8649e60cab622102da5c8d1f94a365的唯一CI 40828194174全部通过（17基线及认证/数据/归属/配额/备份离线）。最终仅更新本文及TASKS，按EXECUTION_V2继承代码证据并跳过纯文档重复CI。真实报告中的测试脚本仅在候选中删除一行尾空白，独立复核确认断言与执行逻辑不变；核心/传输/迁移/镜像原字节哈希一致。此前物理列序、平台service_role默认授权与DO分隔符问题均已修复且完整复验。无云写入、付费调用或生产发布。恢复时长约65秒，不提供RPO/RTO承诺；下一阶段G2等待指令。
