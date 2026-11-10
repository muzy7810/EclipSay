# 国内服务接入与环境验收

更新：2026-10-26。用户要求使用国内服务，选择腾讯云 CloudBase 上海 PG 模式提供身份和数据库，现有 EdgeOne 网站保持原部署。当前范围仍是 G0，不开发 G1 产品账号。

## 已完成与实际证据

- 用户已完成腾讯云登录、官方开发工具授权、免费环境开通及新一次授权。没有待处理的登录步骤。
- 唯一授权测试环境：`fresh-bird-d9gul4kvh7a8b733f`，上海 `ap-shanghai`，状态 NORMAL，实际 PostgreSQL 17.11。
- 套餐 `baas_trial`，到期时间北京时间 2027-04-26 23:59:59；自动续费和超量使用均关闭。体验额度与有效期不是永久免费承诺，没有升级或新增付费购买。
- 真实只读 SQL 成功；`auth`、`auth.users`、`auth.uid()` 存在。没有创建业务表或使用生产数据。
- 用户名密码和邮箱登录开启，匿名和手机号短信关闭。通过官方 ModifyProvider 为 email 身份源开启平台邮件代发，然后重新查询 GetProviders 和登录配置，均确认生效。单独设置 EmailLogin=true 曾返回成功但读回仍为 false，不能只凭更新接口成功验收。
- 本地 PostgreSQL 16 真实运行，独立容器/数据卷/内部网络，只监听127.0.0.1:56322；7项检查包含正确TCP密码接受、错误密码拒绝和事务读写回滚。它不是CloudBase Auth模拟器。
- Supabase临时依赖与准备文件已撤回，没有开通Supabase云服务或启动其容器。

## 本次免费环境的域名限制与接入决定

本账号给localhost和127.0.0.1添加安全域名均被供应商拒绝：OperationDenied.FreePackageDenied。没有新增域名，也没有升级套餐。不把这次实测结果泛化为所有账号的免费套餐能力。

采用官方支持的服务端HTTP API接入：浏览器调用同源Next API，由服务器调用CloudBase。安全域名是浏览器跨域访问白名单，服务端调用不伪造Origin/Referer。实测/auth/v1/signin对随机不存在的用户名返回HTTP 400 / INVALID_USERNAME_OR_PASSWORD，没有颁发令牌，证明当前环境的认证接口可从服务端访问。此结果仅证明通路和无效凭据拒绝，不能证明有效登录、邮件投递、所有受保护接口或完整产品集成通过。

G1必须使用供应商认证协议、受保护的服务端会话、当前用户令牌和所有权检查；不得把CLI管理凭据或service_role暴露给浏览器，也不得仅凭用户提交的userId读写数据。若G1实测发现其他套餐限制，记录具体失败后再决定，不预先购买升级。

## 可重复检查

要求Node >=22.13.0、Git；本地数据库另需Docker Desktop。官方CloudBase CLI 3.8.9已固定在开发依赖中，没有全局安装。

```sh
npm ci --no-audit --no-fund
npm run env:local:init
npm run env:local:up
npm run env:local:check
npm run env:cloud:check
```

云检查需要本机已有有效官方CLI授权；过期时运行官方登录流程，由用户完成账号授权。脚本只查询固定测试目标、执行固定只读SQL，并发送一次随机无效凭据请求；不创建账号、不发送邮件、不更改云配置。报告只写允许列出的非秘密字段，原始认证/身份源输出不落盘、不转发。

证据：artifacts/g0-environment/local-database.json和cloudbase.json；Git忽略这些运行记录。云报告包含提交及工作区状态，最终交付需在干净提交重新运行。本地密码位于忽略目录artifacts/local-env/postgres.env，不要展示或归档。

停止本项目服务且保留数据：`npm run env:local:stop`。没有清空数据命令。脚本拒绝远程Docker端点，核实容器、数据卷和内部网络归属；配置丢失但已有数据卷时停止，不生成替换密码。

本地PG16与云PG17存在版本差异，后续迁移和RLS必须在实际云测试库验证，不能用本地通过替代。本轮预下载的PG17镜像未替换现有实例或数据卷。

离线工程回归使用`npm run check:baseline`，不需要云授权，也不接触模型/语音服务。真实环境检查不加入无凭据的GitHub CI。

## 下一阶段验收边界

G0的身份配置与数据库环境已就绪。以下属于尚未开发的G1：真实用户注册/登录/退出/刷新/过期、邮件实际收件、账号恢复、两账号隔离、业务迁移及云端RLS、共享配额、备份恢复。不得将G0配置通过写成这些功能已实现。

目前没有必须由用户亲手完成的步骤。G1如需验证邮件实际收件，再集中提供明确操作；未经授权不向真实邮箱发送测试邮件。费用、权限扩大和生产发布仍需相应授权。

## 官方依据

- [创建环境与PG模式](https://docs.cloudbase.net/quick-start/create-env)
- [PG身份与权限机制](https://docs.cloudbase.net/authentication-v2/auth/auth-pg)
- [服务端HTTP API](https://docs.cloudbase.net/quick-start/http-api/introduce)
- [HTTP登录接口](https://docs.cloudbase.net/http-api/auth/auth-sign-in)
- [安全域名的CORS含义](https://docs.cloudbase.net/ai/cloudbase-ai-toolkit/mcp-tools)
- [邮箱平台代发配置](https://docs.cloudbase.net/authentication-v2/method/email-login)
- [修改身份源API](https://cloud.tencent.com/document/api/876/129350)
- [EmailProviderConfig.On=TRUE的含义](https://cloud.tencent.com/document/api/876/34822)
- [套餐与资源点](https://cloudbase.cloud.tencent.com/pricing)

实际套餐和配额以当前环境为准。本文件不保存兑换码、设备授权码、登录令牌、SMTP密码或账号永久密钥。
