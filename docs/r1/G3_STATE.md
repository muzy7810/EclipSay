# G3 当前状态

目标：简历/JD驱动的面试、来源可验证，复用G2六轮训练与历史。
状态：COMPLETE / PASS（本轮工程与代表性质量验收）；停留G3，不自动进入G4。
分支：codex/r1-g3-background，草稿PR https://github.com/muzy7810/EclipSay-v0.1/pull/10 。产品实现522972a；仅修旧版本备份测试夹具的d280f8406086bcf6ea2e6b1824bc90a1cc213676已通过最终工程CI41029139070。后续收尾提交仅更新本状态与TASKS，当前head的自动CI以GitHub Checks为准，不在本地重跑17项。

交付：/interview文本/PDF/DOCX输入→核对编辑确认→独立岗位要求→可信来源主问与5追问；原四维评分附背景一致性观察；历史快照、恢复、删档保留/关联删除、同题重练。个性化首题重新开始显式返回准备页；失败不悄悄转通用。
工程验收：离线32项、文件13项（含中文映射/加密/扫描/损坏/资源限制）；固定26标注案例中23个适用案例六轮约束回归，三项分别23/23，3例拒绝场景单列；真实双身份/双进程9组、删除/JD定向4组、补充事务与评分7组；数据库ACL负向检查；真实CUA浏览器12项；PG17备份恢复8组。17项基线与G1/G2/G3离线CI通过。替身结果不代表真实模型质量。
修复：DELETE响应丢失重试由009修复；短JD误删、联系方式占位经历、泛化澄清已在最终background-select-v2.2修复；CI旧v1/v2备份夹具改为显式原迁移ID集合，严格校验未放宽。

真实质量：原6次已耗尽，v1两次无效、v2一次网络未知、三次有效，历史人工结果针对性2/3、单问题3/3、追问不重复1/2原样保留。用户明确追加最多3次后，最终v2.2对G3-22短JD、G3-25冲突回答追问、G3-10注入三例完成3次HTTP200有效输出；独立人工针对性3/3、单问题3/3、追问不重复2/2、零容忍违规0。累计精确9次，原6账本哈希不变，无自动重试、ASR/SOE或新订阅。
质量边界：固定案例是约束回归，最终三例是真实模型代表性确认；小样本不证明所有输出永远正确或真实用户收益。模型仅选择确认来源与受限焦点，服务端验证后生成单问题，一致性观察不判定经历真假。

云环境：固定fresh-bird-d9gul4kvh7a8b733f、ap-shanghai、PG170011、baas_trial、autoRenew=false、overrun=false；001..007沿用，008/009已应用且源/账本一致。008 LF SHA 0b4708f578d2807952594e7f1538c1b013d6c428517694b06ee498458f197e72；009 LF SHA 297c1ef9d101fa39156ba48b092ec161009f8821d35f26d7f8cc0d551e4c05b3；009已部署EOF空行保留，不改写历史。
清理：G3身份/资料/快照/题目/评分/额度残留均0，3040/3041无监听及本轮进程；6个恢复DB及容器已清理。保留3条10/27既有认证会话，G3运行期会话0。备份和浏览器中断旧fixture也已清理。追加3次仅合成文本外部调用，无数据库夹具或预览进程。
文件所有者：A协调、集成、文档/包/最终PR；B唯一产品开发者完成；D独立验收与夹具清理完成。无递归代理，无G4工作。

证据：artifacts/g3-background/{foundation,files,quality-offline,live,delete-retry,extra-live,database-acl,backup-live,real-model,ci}.json；browser/acceptance.json、browser/final-cleanup.json及截图；additional-review/quality-review.json与3个新增预算槽。原real-model-budget六槽不得删除或清零。artifacts私有且不入Git/CI附件；CI仅精确上传纯合成离线结果。
交付报告：父级outputs/EclipSay_G3_交付报告.md、EclipSay_G3_验收结果.json，含最终提交/PR/CI与全部证据边界。
下一动作：交付并停留G3，保留草稿PR供审阅；不合并main、不生产部署、不自动进入G4。
