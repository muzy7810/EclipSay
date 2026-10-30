# G3 当前状态

目标：简历/JD驱动的面试、来源可验证，复用G2六轮训练与历史；不进入G4。
状态：IMPLEMENTED_ENGINEERING_CANDIDATE；等待最终CI与真实模型质量复核，不能宣布G3完整PASS。
分支：codex/r1-g3-background；起点dab2c2f9b3a4961bbdb371019a503f550dbe9fe9。最终提交及草稿PR/CI以GitHub当前head为准。

完成：/interview文本/PDF/DOCX输入→核对编辑确认→独立岗位要求→可信来源主问与5追问；评分保留原四维并附背景一致性观察；历史快照、恢复、删档保留/关联删除、同题重练。个性化首题重新开始显式返回准备页，不悄悄转通用。
验收：离线32项、文件13项（含中文映射/加密/扫描/损坏/资源限制）；固定26标注案例中23个适用案例六轮约束回归，三项分别23/23，3例拒绝场景单列；真实双身份/双进程9组、删除/JD定向4组、补充事务与评分7组；数据库ACL负向检查；真实CUA浏览器12项；PG17备份恢复8组。以上替身结果不代表真实模型质量。
修复：DELETE响应丢失重试由009修复；短JD误删、联系方式占位经历、泛化澄清已在v2.2离线修复并回放已知失败。已应用迁移不得改写。

真实质量：授权6/6已耗尽，v1两次无效、v2一次网络未知、三次有效。独立人工结果：针对性2/3、单问题3/3、追问不重复1/2；无已观察到的隐私/JD冒充/凭空经历违规。v2.2修复后的离线回放不冒充真实复测。
外部剩余门槛：待全部工程检查和草稿PR可审阅后，向用户申请明确追加最多3次文本复核（短JD G3-22、回答来源冲突追问G3-25、注入G3-10；失败也计数、无自动重试）。未授权前不得新增真实调用，不调用ASR/SOE、不新增订阅。

云环境：固定fresh-bird-d9gul4kvh7a8b733f、ap-shanghai、PG170011、baas_trial、autoRenew=false、overrun=false；001..007仅沿用，008/009已应用。008 LF SHA 0b4708f578d2807952594e7f1538c1b013d6c428517694b06ee498458f197e72；009 LF SHA 297c1ef9d101fa39156ba48b092ec161009f8821d35f26d7f8cc0d551e4c05b3。
清理：恢复用6个DB及容器已清；浏览器fixture已正常停止且cleanedUser=true，中断旧fixture亦已精确清理；3040/3041均无监听，D最终只读核对通过：G3身份/业务资料/额度残留均0，保留10/27既有会话，结果见browser/final-cleanup.json及browser/browser-fixture.json。
文件所有者：A协调、集成、文档/包/最终PR；B唯一产品开发者已完成待命；D独立验收及云/本地夹具。无递归代理，不开启G4。

证据：artifacts/g3-background/{foundation,files,quality-offline,live,delete-retry,extra-live,database-acl,backup-live,real-model}.json、browser/acceptance.json与截图；真实模型预算在real-model-budget，不得删除或清零。artifacts私有且不入Git/CI附件；CI仅精确上传纯合成离线结果。
下一动作：最终候选一次草稿PR CI（17基线及G1/G2/G3离线）；根因失败才定向修复。所有工程通过后交付可审阅结果，再等待必要真实复测授权；不合并main、不生产部署、不进入G4。
