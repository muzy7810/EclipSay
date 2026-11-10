import type { Metadata } from "next";
import Link from "next/link";
import { InfoPage } from "@/components/info-page";

export const metadata: Metadata = {
  title: "使用条款 | EclipSay",
  description: "EclipSay 表达训练服务的使用边界。",
};

export default function TermsPage() {
  return <InfoPage
    current="terms"
    eyebrow="使用条款"
    title="练习工具的适用范围"
    description="这些条款说明 EclipSay 能做什么、生成结果的边界，以及使用账号和提交材料时的基本要求。"
    meta="生效日期：2026-11-02"
    sections={[
      { id: "purpose", title: "服务目的", children: <p>EclipSay 提供即兴表达、概念解释、面试、演讲和雅思口语练习。AI 追问、评分和建议用于训练参考，不构成官方考试分数、招聘决定、职业资格或任何录用承诺。</p> },
      { id: "verification", title: "你需要自行核对", children: <p>生成内容可能不准确、不完整或与你的真实经历不一致。请核对转写、事实、数字和建议，不要把 AI 生成内容当作真实经历、业绩证明或专业意见。</p> },
      { id: "allowed-content", title: "允许提交的内容", children: <p>只提交你有权使用、且为完成练习所必要的材料。不要提交密码、验证码、支付信息、身份证件、健康资料、他人的个人经历，或要求绕过评分和权限的内容。系统会尽量减少身份信息，但无法保证你的输入中完全不含敏感数据。</p> },
      { id: "account-use", title: "账号与公平使用", children: <p>请保护自己的登录信息，不共享账号，不自动批量请求或绕过额度。服务可能因维护、供应商故障、网络或额度限制暂时不可用；遇到失败时先保留页面并按提示恢复，避免重复发起可能计费的请求。</p> },
      { id: "content-data", title: "内容与数据", children: <p>你保留提交内容中的权利，并授权服务为生成练习结果、保存历史和执行你主动要求的操作而处理这些内容。数据保存、导出和删除规则见<Link href="/privacy" className="mx-1 text-primary underline underline-offset-2">隐私说明</Link>。</p> },
      { id: "changes", title: "接受与变更", children: <p>继续使用即表示你理解练习结果的限制。若服务范围或规则发生重要变化，EclipSay 会在站内说明。当前问题可通过帮助页的问题反馈入口报告。</p> },
    ]}
  />;
}
