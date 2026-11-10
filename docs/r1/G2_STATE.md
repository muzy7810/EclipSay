# G2 当前状态

目标：按G2_START_HERE.md V3完成五模式持久化、可靠评分、历史、恢复和显式游客导入；不自动进入G3。
状态：IMPLEMENTED_LOCAL_ACCEPTANCE_PASSED；最终工程基线由本分支草稿PR的CI生成，以GitHub当前Checks为准。
分支/提交：codex/r1-g2-training，起点cac3071，产品祖先17b6015；候选提交以git log -1和远端PR head为准。PR基于codex/r1-g1-backup，保留累积交付链，不合并main。
当前批次：A/B/C实现及本地验收已完成，集中交付。
文件所有者：A负责最终集成、评分和文档；B服务端事务/API及迁移完成；C页面接入完成；D独立验收完成。后续变更由A统一协调。
完成：客户端离线10组；真实双进程14组（五模式完成、defense六轮、speech提前完成、权限/并发/版本/重登录/计费保护/导入/删除竞争）；数据库角色负向3项；CUA浏览器6项实际页面操作；PG17备份恢复8组。恢复DB六个均dropped，验收容器及预览3030/3031已清理；本轮真实测试身份/共享会话/额度delta已清理。
待做/交付检查：用gh pr view codex/r1-g2-training --json url,headRefOid,statusCheckRollup读取最终CI结果；若失败只修根因并定向复验。CI包含17基线（Next与portable）及G1/G2离线套件；本地不重复完整构建。无G3自动任务。
运行命令/进程：无本轮预览或真实验收任务；最终CI运行状态见GitHub。
云迁移/夹具：固定授权测试环境fresh-bird-d9gul4kvh7a8b733f，上海免费体验、autoRenew=false/overrun=false、PG17已核验。006/007已应用，不得重放；规范LF SHA分别bb6f3b3f1d241fb5feb3080559d682c65ecbf7a5fa6f7419d1f36c56ddeb44de、753e4e3ab75a8f42de1ac4e3a5aadf57cb9e59ca81879cf0fda021fb9d6514ec。初次冻结竞态已以恢复006原文、追加007解决，未改写云端历史。
证据：artifacts/g2-training/{foundation,live,browser,database-role-negative,environment,frozen-migrations}.json及截图browser-detail-refreshed.png；artifacts/g1-backup/live.json。备份/fixture/私有凭据不进入Git或附件。交付报告在父级outputs/EclipSay_G2_交付报告.md。
边界：账号IELTS文本评分可用，客户端SOE缺服务端证据关联，发音/综合分为null；未保存音频无法恢复；测试使用上游替身，不代表真实供应商质量或生产部署。
下一条动作：读取本分支草稿PR的CI结果，交付后停留G2；只有用户另行指示才开展G3。
