import type { Metadata } from "next";
import { QrLogin } from "./qr-login";

export const metadata: Metadata = {
  title: "微信扫码登录 | The Twilight Zone",
  description: "使用微信小程序「暮色营地」扫码，进入公会工作台。",
};

export default function LoginPage() {
  return <QrLogin />;
}
