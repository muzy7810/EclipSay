# G1-5 活动任务卡

状态：VERIFYING。2026-10-29；分支codex/r1-g1-backup，依赖02595476771450bec28ef806704b7818bbffed84。范围仅测试环境应用数据备份/隔离恢复，不发布生产、不修改云原表、不增加云费用。

A：范围、固定Docker恢复传输、管理CLI、私钥ACL、package/CI、文档和交付；B：scripts/backup/core.mjs；D：check-backup-foundation/live.mjs和独立复核。C本批不启用。同文件单一所有者，真实Docker/云夹具串行由D执行。

备份对象：eclipsay_data八表及eclipsay_quota_private四表；迁移002..005账本；001..005源码摘要；结构/约束/索引/触发器/RLS/ACL/函数签名。固定授权Env上海PG17。单条SELECT同一MVCC语句快照，行保存原始JSON文本避免bigint精度损失。AES-256-GCM、独立32字节备份key；密文/私钥分目录且Git忽略，Windows私钥仅当前用户SID可读写。不备份供应商auth.users/密码、BFF会话和恢复屏障；恢复后全部重新登录。密文最大4MiB，超限失败，不截断。

恢复目标：固定本机Docker socket、专属label与digest的PG17容器；none网络、无端口/卷、tmpfs；仅本进程新建并标记的eclipsay_restore_<16hex>空库。禁止云恢复、非空覆盖、随意指定目标；auth.uid仅局部依赖stub。导入一个事务内先比较原始数据/ledger/catalog，再将reserved/running业务/计费操作转unknown保留预算，旧成功缓存/未知键不自动重放。失败整笔回滚；清理仅自身DB/容器。

验收：B01加密往返、wrongkey/tamper/version/上限；B02迁移/表集合/manifest/大整数及dollar-tag文本；B03云只读快照→真实PG17空库恢复，12表/hash及catalog严格一致；B04两owner关联、权限、bigint CAS、未知/进行中预算保护；B05中途FK故障回滚、重试恢复、非空/重复恢复/非本地/非本进程库拒绝；B06资源清理、敏感信息不出报告。CI统一17基线+既有离线+backup离线，本地不重复应用构建。

检查点：D离线11组、真实恢复8组通过，6个临时库及容器均清理，依赖摘要前后相同；管理CLI的create与drill均实跑通过，lint零错误。此前失败已定位并修复：物理列序按列名规范化；本地重现平台service_role public函数默认EXECUTE（保留完整ACL断言）；验证DO分隔符与正文冲突已修。下一步候选提交与唯一PR CI运行17基线及全部离线；不重复本地构建或仅因提交SHA变更重跑同依赖真实SQL。最终文档将明确证据继承，G2等待下一指令。
