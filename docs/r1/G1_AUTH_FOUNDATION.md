# G1 第一部分：认证最小通路

本文件保留 G1-1A 历史实现和验收边界。后续 G1-1B 已改用共享加密会话存储，当前说明见 [完整账号流程](G1_ACCOUNT_FLOWS.md)，不要把下文的 15 分钟 Cookie / 无刷新策略当作当前分支行为。

日期：2026-10-27。用户已授权“第一阶段的第一部分开工”，按已确认的G1分工执行G1-0开工核对及G1-1A认证最小通路。本文件描述本批实现，不代表整个G1完成。

## 开工核对与实现范围

- 基于G0最终提交87ce43d，在独立分支codex/r1-g1-auth-foundation开发。实际工作副本继续使用本任务原有work/eclipsay，没有在新的空聊天目录复制第二份源码。
- 开工时重新运行云环境5项预检，真实上海PG测试环境、官方CLI授权及原费用开关仍有效；未升级套餐。
- 角色：主智能体负责HTTP路由、加密会话、配置、测试与集成；认证智能体负责CloudBase协议适配；独立验收智能体只读复核及异常检查。本批没有启动业务数据库/配额开发。
- 文件归属：认证模块lib/server/auth/cloudbase.ts由认证角色负责；其他本批文件由主智能体负责。公共文件和配置统一集成，未覆盖用户改动。

## 本批接口契约

| 接口 | 请求 | 成功响应data | 约束 |
|---|---|---|---|
| POST /api/auth/sign-in | JSON：username、password | user:{id,displayName}及expiresAt | 必须带与配置完全一致的Origin；拒绝额外身份字段；JSON最多8192字节；成功前调用供应商受保护用户接口确认身份 |
| GET /api/me | 浏览器会话Cookie | {id,displayName} | 每次查询真实供应商当前用户；不接受客户端userId、oai身份头或任意Bearer覆盖身份 |
| POST /api/auth/sign-out | 同源请求及会话Cookie | {signedOut:true} | 先由供应商撤销令牌，再清Cookie；无会话/已失效会话幂等；供应商故障明确失败，不伪装退出成功 |

id为真实身份服务用户ID；业务profile表尚未建立。本批GET /api/me只提供最小可信身份，后续个人资料字段在G1数据基础接入。

成功：{data,requestId}。失败：{error:{code,message,retryable},requestId}。400输入无效；401未登录或凭据无效；403来源不符；413超限；415非JSON；429频繁尝试/供应商要求额外验证；502上游响应异常；503缺少配置或服务不可达。所有返回no-store，不透传供应商原文或秘密。

## 会话与撤销机制

使用供应商成熟密码登录协议，不自行实现密码散列、验证码或JWT签发。应用只保留供应商access_token，连同随机设备ID和到期时间，以Node内置AES-256-GCM封装在HttpOnly Cookie中。加密随机nonce，附加认证数据绑定环境和站点Origin，跨实例共用显式配置的32字节密钥。

Cookie有效期取供应商期限和15分钟的较小值；服务器同样校验到期，不只依赖浏览器自动删除。HTTPS使用__Host-前缀、Secure、Path=/、SameSite=Strict且不设置Domain；HTTP只允许回环开发地址。篡改、重复Cookie或错误部署密钥均不能通过解封。

供应商access_token仍须每次由/auth/v1/user/me验证，不能只解密Cookie或解码JWT后信任身份。退出调用/auth/v1/user/signout，使供应商令牌跨实例失效，不能只清本地Cookie。

不保存refresh_token；本批没有自动刷新、长期免登录或账号恢复功能。15分钟后需重新登录，刷新与完整会话策略留给G1-1B。登录另外保留有限的实例级尝试限制和供应商节流处理，它不能替代后续共享配额。

## 配置

应用运行时只需要：

```dotenv
CLOUDBASE_ENV_ID=fresh-bird-d9gul4kvh7a8b733f
ECLIPSAY_APP_ORIGIN=http://localhost:3000
ECLIPSAY_AUTH_COOKIE_SECRET=<32个随机字节的64位十六进制编码>
```

Origin必须精确匹配，不带尾斜线；公开站点必须HTTPS。密钥在服务器秘密配置中生成并跨实例共享，不能NEXT_PUBLIC暴露、提交Git或在日志中显示。更换密钥会使旧应用Cookie失效。应用不使用腾讯云账号永久密钥或开发工具缓存凭据。

当前适配固定到已授权测试环境；这不是正式环境发布配置。示例仅列变量名和非秘密值，检查脚本运行时在内存生成测试密钥，没有落盘生产密钥。离线基线仍要求根目录没有有效.env文件，不删除用户配置来运行检查。

## 验收方法和证据

```sh
npm run check:baseline
npm run check:auth
npm run check:auth:live
```

前两项不需要真实账号或云秘密。check:auth执行18组供应商替身/路由与Cookie异常检查；GitHub CI在原17项之后增加这一项。在线检查与离线回归分开，不能以替身成功替代真实登录。

check:auth:live要求有效官方CLI授权。它先记录完整源码SHA-256清单，在隔离离线环境强制构建当前Next源码，禁止复用未知旧构建，并在整轮结束验证源码未变化。之后只针对固定上海环境，创建一个随机命名、无邮箱手机号的临时externalUser，密码仅在本次进程内存中生成，启动两个独立Next实例并共享测试会话密钥。实测正确/错误登录、可信当前用户、跨实例访问、篡改拒绝、外域退出拒绝、供应商退出、旧Cookie双实例重放拒绝和重新登录。结束时只删除本次创建返回的UID，停止自有测试进程。

在线检查不发送邮件，不调用模型、ASR或SOE，不更改费用开关，不修改业务schema。认证管理CLI只用于测试用户准备和清理，不注入应用服务。它会产生供应商认证及管理请求，不承诺资源点消耗为0。

证据写入忽略目录artifacts/g1/auth-offline.json及auth-live.json，包含提交和dirty状态、通过项与清理结果，在线报告另有源码摘要、清单及强制构建结果，不保存密码、密钥、Cookie或令牌。最终交付以干净最终提交重跑的结果为准。真实账号测试是HTTP集成检查；完整浏览器账号界面和真实邮件收件未在本批实施。

## 留给后续单元

- G1-1B：可操作账号界面、用户自助注册、刷新/过期完整策略、真实邮件验证与恢复。
- G1-2/G1-3：业务schema、RLS与访问层、完整两账号业务数据隔离。
- G1-4/G1-5：共享付费配额/幂等及备份恢复演练。
- G2及以后：训练历史、简历/JD面试、复盘和榜单。

本批不合并main、不部署正式站。G0草稿PR仍独立保留，新功能PR以G0分支为基底，避免把G0改动混作本批新功能。

## 官方协议依据

- [用户名密码登录](https://docs.cloudbase.net/http-api/auth/auth-sign-in)
- [获取当前用户](https://docs.cloudbase.net/http-api/auth/user-me)
- [退出与令牌撤销](https://docs.cloudbase.net/http-api/auth/auth-sign-out)
- [管理API创建隔离测试用户](https://cloud.tencent.com/document/api/876/127961)

官方文档只能证明协议设计；实际跨实例撤销是否生效，以本批真实环境测试为证据。
