import { WarcraftLogsClient } from "@ttz/warcraft-logs";

export const WCL_CLIENT = Symbol("WCL_CLIENT");

/** Builds the shared server-to-server WCL client from the application environment. */
export const wclClientProvider = {
  provide: WCL_CLIENT,
  useFactory: () => new WarcraftLogsClient(process.env.WCL_CLIENT_ID ?? "", process.env.WCL_CLIENT_SECRET ?? ""),
};
