import { formatTtzDateTime } from "@ttz/time";
import packageJson from "../../package.json";

const currentYear = formatTtzDateTime(new Date(), "yyyy");

export const APP_CONFIG = {
  name: "The Twilight Zone",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  repository: "",
  version: packageJson.version,
  copyright: `© ${currentYear}, The Twilight Zone.`,
  meta: {
    title: "TTZ 公会站 | The Twilight Zone",
    description: "伊森利恩部落 The Twilight Zone 公会活动、报名与出勤工作台。",
  },
};
