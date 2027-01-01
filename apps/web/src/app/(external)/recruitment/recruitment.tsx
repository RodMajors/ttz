"use client";

import { useQuery } from "@tanstack/react-query";
import { publicHrContactSchema } from "@ttz/contracts";
import { ArrowUpRight, Check, Copy, Crosshair, HeartPulse, RefreshCw, Shield } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Image from "next/image";
import { useState } from "react";
import { apiRequest } from "@/lib/api-client";
import { MemberStage } from "../_components/member-stage";
import styles from "./recruitment.module.css";

const roles = [
  { name: "坦克", icon: Shield, line: "我喜欢站在队伍最前面，带大家稳稳接住每一波怪。" },
  { name: "治疗", icon: HeartPulse, line: "我习惯盯着团队框架，喜欢在最后一秒把队友拉回来。" },
  { name: "输出", icon: Crosshair, line: "我喜欢研究输出循环，也愿意接好每一次打断。" },
];

function CopyText({ text, label }: { text: string; label: string }) {
  const [result, setResult] = useState<"success" | "manual">();
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setResult("success");
    } catch {
      setResult("manual");
    }
  }
  return (
    <button type="button" className={styles.copy} onClick={copy} onBlur={() => setResult(undefined)} aria-live="polite">
      {result === "success" ? <Check size={16} /> : <Copy size={16} />}
      {result === "manual" ? "请选中文字复制" : result === "success" ? "已复制" : label}
    </button>
  );
}

function HrContact() {
  const [failedUrl, setFailedUrl] = useState<string>();
  const contact = useQuery({
    queryKey: ["public", "hr-contact"],
    queryFn: ({ signal }) => apiRequest("/recruitment/hr-contact", publicHrContactSchema, { signal }),
    retry: false,
    refetchOnWindowFocus: true,
  });
  const details = contact.data;
  const refresh = (
    <button
      type="button"
      className={styles.copy}
      disabled={contact.isFetching}
      onClick={async () => {
        await contact.refetch();
        setFailedUrl(undefined);
      }}
    >
      <RefreshCw size={16} /> {contact.isFetching ? "正在刷新…" : "刷新二维码"}
    </button>
  );
  if (contact.isPending) return <p role="status">正在加载 HR 微信二维码…</p>;
  if (contact.isError || !details || failedUrl === details.qrUrl) {
    return (
      <div aria-live="polite">
        <p>
          {contact.isError || details
            ? "暂时无法显示 HR 微信二维码，请重试。"
            : "HR 暂未发布微信二维码，请稍后再来联系。"}
        </p>
        {refresh}
      </div>
    );
  }
  return (
    <figure className={styles.contact}>
      <a href={details.qrUrl} target="_blank" rel="noreferrer" aria-label="查看微信二维码原图">
        <Image
          key={details.qrUrl}
          src={details.qrUrl}
          width={480}
          height={480}
          unoptimized
          alt={`HR ${details.ownerName} 的微信二维码`}
          onError={() => setFailedUrl(details.qrUrl)}
        />
      </a>
      <figcaption>
        <strong>HR · {details.ownerName}</strong>
        <p>微信扫码添加好友，发送你的角色名和自我介绍。</p>
        <div className={styles.actions}>
          <a href={details.qrUrl} target="_blank" rel="noreferrer" className={styles.copy}>
            查看原图 <ArrowUpRight size={16} />
          </a>
          {refresh}
        </div>
      </figcaption>
    </figure>
  );
}

export function Recruitment() {
  const [index, setIndex] = useState(0);
  const role = roles[index];
  const message = `你好，我想加入 TTZ，主玩${role.name}。${role.line}`;
  return (
    <MemberStage label="Recruitment" title="加入我们">
      <div className={styles.content}>
        <p className={styles.intro}>入会须完成以下两步，方便 HR 核对你的角色。</p>
        <section>
          <h2>
            <span>01</span> 微信扫码联系 HR
          </h2>
          <HrContact />
          <fieldset className={styles.choices} aria-label="选择职责，生成微信自我介绍">
            {roles.map(({ name, icon: Icon }, i) => (
              <button type="button" key={name} aria-pressed={index === i} onClick={() => setIndex(i)}>
                <Icon size={18} strokeWidth={1.5} />
                {name}
                {index === i && <motion.i layoutId="role" />}
              </button>
            ))}
          </fieldset>
          <div aria-live="polite" className={styles.message}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.p
                key={role.name}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
              >
                {message}
              </motion.p>
            </AnimatePresence>
          </div>
          <CopyText key={role.name} text={message} label="复制自我介绍" />
        </section>
        <section>
          <h2>
            <span>02</span> 在游戏内申请入会
          </h2>
          <p>打开「公会与社区」，搜索下方公会名。确认服务器为伊森利恩、阵营为部落后提交申请。</p>
          <div className={styles.row}>
            <strong>The Twilight Zone</strong>
            <CopyText text="The Twilight Zone" label="复制公会名" />
          </div>
        </section>
      </div>
    </MemberStage>
  );
}
