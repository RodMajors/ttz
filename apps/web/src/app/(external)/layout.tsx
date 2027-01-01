import localFont from "next/font/local";
import type { ReactNode } from "react";
import { TwilightShell } from "./_components/twilight-shell";

const cinzel = localFont({ src: "./_fonts/cinzel.woff2", variable: "--font-cinzel", weight: "400 900" });

export default function ExternalLayout({ children }: { children: ReactNode }) {
  return (
    <div className={cinzel.variable}>
      <TwilightShell>{children}</TwilightShell>
    </div>
  );
}
