import type { Metadata } from "next";
import Link from "next/link";
import { InfoPage } from "@/components/info-page";

export const metadata: Metadata = {
  title: "使用帮助 | EclipSay",
  description: "EclipSay 的登录、录音、训练恢复和数据管理说明。",
};

export default function HelpPage() {
  return <InfoPage
    current="help"
    eyebrow="使用帮助"
    title="开始练习，以及遇到问题时怎么办"
    description="EclipSay 支持语音、文字、历史恢复和同题重练。遇到失败时，已确认的回答和评分状态会分别保存。"
    sections={[
      {
        id: "first-practice",
        title: "第一次练习",
        children: <ol className="list-decimal space-y-2 pl-5">
          <li>登录账号，或在登录页明确选择“先以游客身份体验”。游客体验为三轮，记录只保存在当前浏览器。</li>
          <li>选择基础训练或专项训练。面试可选择上传简历、填写岗位方向，或直接进行通用面试。</li>
        </ol>,
      },
      {
        id: "microphone",
        title: "录音、转写与提交",
        children: <>
          <p>可用语音或文字回答。录音由你主动开始，结束后先核对转写，再确认回答。若麦克风权限被拒绝，可重新授权后刷新，或改用文字回答。</p>
          <p>建议使用最新版 Chrome 或 Edge，并通过 HTTPS 或本机地址访问。锁屏、切后台或浏览器被系统回收后，尚未保存的录音可能无法恢复。</p>
        </>,
      },
      {
        id: "results",
        title: "查看反馈和训练历史",
        children: <p>完成全部轮次后查看反馈。训练完成和评分成功是两个状态。打开<Link href="/history" className="mx-1 text-primary underline">训练历史</Link>查看详情、继续未完成训练或同题重练。</p>,
      },
      {
        id: "data",
        title: "管理账号和游客数据",
        children: <p>登录后可通过<Link href="/account/data" className="mx-1 text-primary underline">我的数据</Link>下载或清除账号学习数据。游客记录保存在当前浏览器，登录后可在训练历史选择手动导入。</p>,
      },
      {
        id: "common-questions",
        title: "常见问题",
        children: <dl className="space-y-4">
          <div><dt className="font-medium">没有收到验证码</dt><dd className="mt-1 text-muted-foreground">先检查垃圾邮件和邮箱地址，倒计时结束后再重试一次。接口返回成功不等于邮件已经到达；不要连续重复发送。</dd></div>
          <div><dt className="font-medium">评分没有生成</dt><dd className="mt-1 text-muted-foreground">回答通常已经保存。先从历史查看状态；明确显示失败后再重试，显示“待确认”时不要重复提交，避免重复调用付费服务。</dd></div>
          <div><dt className="font-medium">刷新后找不到训练</dt><dd className="mt-1 text-muted-foreground">从训练历史继续最后已保存的一轮。游客记录只存在当前浏览器；换浏览器或清除站点数据后无法恢复。</dd></div>
          <div><dt className="font-medium">想导出或删除记录</dt><dd className="mt-1 text-muted-foreground">打开<Link href="/account/data" className="ml-1 text-primary underline underline-offset-2">我的数据</Link>，可下载账号学习数据、清除账号学习数据或查看、清除本机游客记录。</dd></div>
        </dl>,
      },
      {
        id: "feedback",
        title: "仍然无法解决",
        children: <>
          <p>请记录发生时间、页面地址、操作步骤、预期结果和可复制的错误文字。不要发送密码、验证码、完整简历或其他敏感个人信息。</p>
          <a href="https://github.com/muzy7810/EclipSay-v0.1/issues" target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-2">前往问题反馈页面</a>
        </>,
      },
    ]}
  />;
}
