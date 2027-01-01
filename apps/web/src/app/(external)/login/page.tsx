import type { Metadata } from "next";
import { QrLogin } from "./qr-login";

export const metadata: Metadata = {
  title: "微信扫码登录 | The Twilight Zone",
  description: "使用 TTZ 微信小程序扫码，进入公会工作台。",
};

export default function LoginPage() {
  return <QrLogin />;
}
