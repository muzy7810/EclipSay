import type { Metadata } from "next";
import Link from "next/link";
import { InfoPage } from "@/components/info-page";

export const metadata: Metadata = {
  title: "隐私说明 | EclipSay",
  description: "EclipSay 保存哪些数据、用于什么目的，以及如何导出或删除。",
};

export default function PrivacyPage() {
  return <InfoPage
    current="privacy"
    eyebrow="隐私说明"
    title="你的练习数据如何被使用"
    description="本说明覆盖 EclipSay 网站当前的表达训练功能，并说明账号数据与游客本地数据的边界。"
    meta="生效日期：2026-11-02"
    sections={[
      { id: "stored-data", title: "我们保存什么", children: <p>登录账号、账号标识、公开昵称与榜单参与状态；你主动提交的简历文字、岗位信息、题目答案、评分与反馈；用于恢复训练和统计的会话状态与产品事件。原始音频只在录音与转写过程中处理，当前业务数据库不长期保存音频。</p> },
      { id: "purpose", title: "为什么使用", children: <p>用于完成登录、保存训练、生成追问和反馈、恢复历史、提供同题重练、计算训练概览与自愿参加的周榜，以及排查服务故障和防止滥用。</p> },
      { id: "third-parties", title: "第三方服务", children: <p>账号和数据库由腾讯云 CloudBase 提供；语音可能发送至腾讯云语音识别与发音评测服务；训练材料和回答可能发送至 DeepSeek 生成题目、追问或反馈。请勿上传与服务无关的身份证、健康、金融或他人的敏感信息。</p> },
      { id: "guest-data", title: "游客数据", children: <p>明确选择游客后，题目、已确认回答和已生成反馈保存在当前浏览器的 localStorage；临时训练和操作状态保存在 sessionStorage。最多保留 50 条游客记录，清除浏览器站点数据后无法恢复。游客记录不会自动上传到账号。</p> },
      { id: "retention", title: "保存期限与控制", children: <p>账号学习数据保存到你主动删除，或服务依法停止并完成清理为止。打开<Link href="/account/data" className="mx-1 text-primary underline underline-offset-2">我的数据</Link>可以查看本机游客记录，也可以下载或永久清除账号学习数据。清除学习数据不会删除 CloudBase 登录身份；如需进一步注销登录身份，请通过帮助页的问题反馈入口联系维护者。</p> },
      { id: "public-info", title: "公开信息", children: <p>只有主动加入训练榜后，其他用户才能看到你设置的公开昵称、本周有效训练天数和名次。榜单不公开邮箱、题目、回答或具体成绩。退出榜单后立即不再出现在公开查询中。</p> },
      { id: "security", title: "安全", children: <p>服务在服务端保存供应商密钥，账号权限和业务数据按用户隔离，并限制付费接口的重复调用和额度。任何互联网服务都无法承诺绝对安全；发现异常时请停止提交敏感材料并保留非敏感错误信息。</p> },
    ]}
  />;
}
