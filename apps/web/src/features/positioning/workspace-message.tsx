import type { ReactNode } from "react";

/** 不遮挡画布命中区域的短时操作提示。 */
export function WorkspaceMessage({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex justify-center">
      <p
        role="status"
        className="rounded border border-sky-400/60 bg-sky-950/90 px-3 py-1.5 text-xs text-sky-100 shadow"
      >
        {children}
      </p>
    </div>
  );
}
