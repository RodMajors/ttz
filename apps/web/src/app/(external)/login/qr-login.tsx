"use client";

import { useQueryClient } from "@tanstack/react-query";
import { type AuthUserDto, authUserSchema, qrSessionSchema, qrSessionStatusSchema } from "@ttz/contracts";
import { ArrowRight, Check, QrCode, RefreshCw, ScanLine, Smartphone } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { apiRequest, isLocalDevelopmentApi } from "@/lib/api-client";
import { MemberStage } from "../_components/member-stage";
import { LocalLogin } from "./local-login";
import styles from "./qr-login.module.css";

export function QrLogin() {
  const [local, setLocal] = useState(false);
  const router = useRouter();
  const client = useQueryClient();
  const onLogin = useCallback(
    (user: AuthUserDto) => {
      client.clear();
      client.setQueryData(["auth", "me"], user);
      router.replace(user.isApproved ? "/dashboard" : "/member-status");
    },
    [client, router],
  );

  return (
    <MemberStage label="Member Access" title={local ? "本地测试登录" : "微信扫码登录"}>
      {local ? <LocalLogin onLogin={onLogin} /> : <ScanLogin onLogin={onLogin} />}
      {isLocalDevelopmentApi() && (
        <Button type="button" variant="ghost" size="sm" onClick={() => setLocal(!local)}>
          {local ? "使用微信扫码登录" : "本地测试登录"}
          <ArrowRight data-icon="inline-end" />
        </Button>
      )}
    </MemberStage>
  );
}

const messages = {
  CREATING: "正在生成二维码…",
  PENDING: "打开 TTZ 微信小程序，选择「扫描网页二维码」",
  SCANNED: "已扫码，请在小程序中确认登录。",
  CONFIRMED: "登录成功，正在进入公会站…",
  EXPIRED: "二维码已过期，请重新生成。",
  CANCELLED: "已在小程序中取消登录。",
  ERROR: "暂时无法登录，请检查网络后重试。",
};

function ScanLogin({ onLogin }: { onLogin: (user: AuthUserDto) => void }) {
  const [attempt, setAttempt] = useState(0);
  const [image, setImage] = useState("");
  const [status, setStatus] = useState<keyof typeof messages>("CREATING");
  const retryable = status === "EXPIRED" || status === "CANCELLED" || status === "ERROR";

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number;
    async function start() {
      try {
        const session = await apiRequest("/auth/qr-sessions", qrSessionSchema, { method: "POST", signal });
        const loginNo = encodeURIComponent(session.loginNo);
        const payload = `ttz-miniapp://login?loginNo=${loginNo}&nonce=${encodeURIComponent(session.nonce)}`;
        const url = await QRCode.toDataURL(payload, { errorCorrectionLevel: "M", margin: 4, width: 440 });
        if (signal.aborted) return;
        setImage(url);
        setStatus("PENDING");
        async function poll() {
          try {
            const result = await apiRequest(`/auth/qr-sessions/${loginNo}`, qrSessionStatusSchema, {
              headers: { "x-ttz-browser-secret": session.browserSecret },
              signal,
            });
            if (signal.aborted) return;
            setStatus(result.status);
            if (result.status === "PENDING" || result.status === "SCANNED") {
              timer = window.setTimeout(poll, 1_500);
            } else if (result.status === "CONFIRMED") {
              const user = await apiRequest("/auth/me", authUserSchema, { signal });
              if (!signal.aborted) onLogin(user);
            }
          } catch {
            if (!signal.aborted) setStatus("ERROR");
          }
        }
        timer = window.setTimeout(poll, 1_500);
      } catch {
        if (!signal.aborted) setStatus("ERROR");
      }
    }
    timer = window.setTimeout(start, 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [attempt, onLogin]);

  return (
    <>
      <div className={styles.dial}>
        <svg aria-hidden="true" viewBox="0 0 320 320" className={styles.orbit}>
          <circle cx="160" cy="160" r="147" strokeOpacity="0.4" strokeDasharray="1 8.236" strokeWidth="4" />
          <circle cx="160" cy="160" r="155" strokeDasharray="184 59.47" strokeOpacity="0.45" />
          <path d="M160 0l4 10-4 10-4-10zM160 300l4 10-4 10-4-10z" fill="currentColor" stroke="none" />
        </svg>
        <div className={styles.face} key={status}>
          {status === "PENDING" ? (
            <Image src={image} alt="TTZ 小程序登录二维码" width={440} height={440} unoptimized />
          ) : status === "SCANNED" ? (
            <Smartphone aria-hidden="true" />
          ) : status === "CONFIRMED" ? (
            <Check aria-hidden="true" />
          ) : retryable ? (
            <>
              <QrCode aria-hidden="true" />
              <Button
                type="button"
                variant="link"
                onClick={() => {
                  setStatus("CREATING");
                  setAttempt(attempt + 1);
                }}
              >
                <RefreshCw data-icon="inline-start" />
                重新生成
              </Button>
            </>
          ) : (
            <ScanLine aria-hidden="true" />
          )}
        </div>
      </div>
      <p aria-live="polite" className="text-center text-muted-foreground text-sm leading-7">
        {messages[status]}
      </p>
    </>
  );
}
