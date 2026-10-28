# G1-2：业务数据基础与可信资料

日期：2026-10-28。基于 G1-1B 的 `ecdcd68`，在 `codex/r1-g1-data-foundation` 实现。本批交付数据库基础、数据访问层及当前用户资料接口；最终同提交检查和独立验收结果见交付报告，不代表整个 G1 或训练历史功能完成。

## 范围与分工

数据角色负责 `002_business_foundation.sql`，认证角色负责当前会话的服务端身份读取、数据访问层和 `/api/me`；主智能体负责迁移执行、真实联调、集成和文档，验收角色只读复核。主智能体集成了响应大小边界和相关异常检查。

新增数据库独立于现有 `eclipsay_auth_private` 会话库。旧 D1 空脚手架不参与本批数据请求，不作为 PostgreSQL 的替代或降级。

## 数据结构

| 表（eclipsay_data schema） | 用途 | 主要约束 |
|---|---|---|
| profiles | 用户资料根 | owner_id text 主键；昵称 1–64 Unicode 字符、拒绝控制字符；默认不参加榜单；版本和更新时间由触发器维护 |
| training_profiles | 经历档案 | draft/confirmed；有界 JSON 数组、版本及时间；来源通过片段关联，不重复存一份来源数组 |
| source_fragments | 档案来源片段 | 同 owner 档案外键、来源类型、最多 20000 字符 |
| training_sessions | 五种训练的会话基础 | 模式、语言、难度、完成时间、档案/重练来源与背景快照；IELTS 仅英文；岗位描述最多 10000 字符 |
| turns | 题目与确认回答 | session/turn_index 唯一；有界文本及观察 JSON；同 owner 会话关联 |
| evaluations | 独立评分状态与版本 | pending/succeeded/failed；成功有结果、失败有错误码；成功缓存不能改写；新评版本唯一 |
| operations | 后续幂等与预留记录基础 | 同 owner 幂等键唯一、请求摘要、状态/结算时间；关联会话和评分任务一致 |
| product_events | 后续事件统计基础 | 允许的事件种类、时间、测试标记及同 owner 关联；没有回答全文、简历全文、音频或任意 payload 字段 |

业务 ID 使用 UUID，供应商用户 ID 保持 text。真实环境的 auth.users.id 是 bigint，因此不强行耦合供应商内部表：业务根只能按真实认证用户的 `auth.uid()::text` 建立，其他表通过 profiles 和复合外键关联。删除供应商账号不会自动清除业务数据；账号注销与数据保留生命周期须后续明确实现。

所有时间为 timestamptz 保存同一 UTC 时刻，响应允许带时区偏移；展示按 Asia/Shanghai。缺失评分保留 null/pending，不能生成占位零分。

## 访问边界

八表启用所有者 RLS。七张训练业务表本批只给 authenticated 读取权限，不允许通过普通用户令牌直接创建评分、事件、操作或训练记录。profiles 只开放本人的有限列写入；用户不能覆盖 owner、创建时间或版本。版本与更新时间由数据库触发器维护。

public 暴露四个 SECURITY INVOKER RPC：

- `eclipsay_data_profile_ensure(p_display_name)`：按可信 UID 首次建立资料，后续不覆盖已保存昵称或偏好。
- `eclipsay_data_profile_patch(p_display_name,p_leaderboard_opt_in,p_expected_version)`：NULL 表示不更改，false 保留原布尔语义，版本不匹配返回冲突。
- `eclipsay_data_get(p_resource,p_id)`：仅固定的七种资源，返回本人单条数据；他人和不存在的 ID 均为 missing。
- `eclipsay_data_list(p_resource,p_limit,p_before_created_at,p_before_id)`：默认20、最大50；成对稳定游标，按 created_at/id 倒序；摘要不包含回答、档案正文、评分结果或请求摘要。

函数固定 search_path，校验真实角色及 UID，调用时仍受表级权限和 RLS 约束。不能把 RPC 的 EXECUTE grant 当作唯一安全边界，依据见 [CloudBase 官方 RPC 说明](https://docs.cloudbase.net/database/postgresql/rpc)。

服务端访问层为 `lib/server/data/client.ts`。它只使用从加密共享会话中取得、并向供应商核验过的当前用户 JWT；没有 anon、管理凭据、固定用户或内存数据 fallback。请求超时10秒，响应上限2MiB，覆盖单条最大1MB评分的 JSON 包装。资料输出白名单，资源返回还核对 owner 和请求 ID；错误不回显 SQL、令牌或供应商原文。

本批没有新增训练会话 HTTP 路由或历史页面。后续写入必须通过受控业务动作及状态校验实现，不能直接把当前只读授权扩大为任意写入。

## 当前用户接口

GET `/api/me` 返回 `{id,displayName,leaderboardOptIn,version,createdAt,updatedAt}`，保留原 id/displayName 兼容性；首次读取建立最小资料，后续读取不被供应商昵称覆盖。

PATCH `/api/me` 接受 `displayName?`、`leaderboardOptIn?`、必需 `expectedVersion`，至少修改一个字段。拒绝额外字段、空昵称、超过64字符或控制字符、错误类型及无效版本。来源与 JSON 大小限制沿用账号接口。无会话401、外域403、无效输入400、并发版本冲突409；数据库未配置或不可用时返回安全503，不能退回虚假的成功资料。

## 迁移与运行

```sh
npm run env:data:prepare
npm run check:data
npm run check:data:live
```

仅支持已授权上海测试环境 `fresh-bird-d9gul4kvh7a8b733f`。准备先核验 PG17、免费试用及原续费/超额开关，再把迁移和版本账本放在同一连接、同一事务及 advisory lock 中执行。源码 LF 规范化后计算 SHA-256，重复同摘要不重放，版本摘要不同则拒绝；首次应用时拒绝已有未纳管的同名业务 schema。发生不确定响应时只读账本确认是否已经提交，不盲目重试。

SQL 经标准输入交给官方 CLI，以免 Windows 参数长度截断；管理工具授权不进入应用运行时。`eclipsay_migrations.versions` 只用于管理迁移，应用角色无访问权。首轮报告保留了此前业务 schema 不存在的实际结果。002 已在测试库落账，后续结构修正应追加新版本，不重写历史摘要。

## 验收证据与限制

开发联调已通过20组离线、20项真实检查；最后交付需再次绑定干净最终提交，并保留原17项基线、32组认证检查、19项认证真实检查和远端CI。独立复核与实际最终计数以交付报告为准。

真实数据检查包括：首次空 schema、表/RLS/索引、摘要漂移拒绝、未纳管 schema 拒绝、事务回滚、两个连接迁移只应用一次、两个真实供应商账号的资料和资源读取、版本竞争、逐项复合外键、无 owner 条件的 RLS 和普通写权限拒绝、游标分页、大记录及有数据后的同文件重放。

管理 SQL 只创建本轮专属合成夹具并测试结构约束，不用管理返回值证明真实用户隔离；真实 JWT 网关读取与显式 SET ROLE 数据库权限检查分开记录。结束清理本轮返回的 UID、对应资料和级联业务记录、加密会话及隔离迁移探针；不删除用户手动注册的账号。报告不保存真实密码、JWT、Cookie 或私有运行配置。

G1-3 完整业务访问动作矩阵、G1-4 共享付费配额、G1-5 备份恢复仍未完成；G2 才接训练落库与历史界面。未调用模型、ASR、SOE或邮件，未合并 main、升级套餐或部署生产。
