"use client";

import { type ComponentProps, useCallback, useState } from "react";
import { AlertDialogContent as BaseAlertDialogContent } from "@/components/ui/alert-dialog";
import { DialogContent as BaseDialogContent } from "@/components/ui/dialog";
import { SelectPortalContext } from "./select-portal-context";

let removeOutsideClickGuard: (() => void) | undefined;

function preventOutsideClickThrough() {
  removeOutsideClickGuard?.();
  const guard = (event: MouseEvent) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    removeOutsideClickGuard?.();
  };
  document.addEventListener("click", guard, true);
  const timeout = window.setTimeout(() => removeOutsideClickGuard?.(), 500);
  removeOutsideClickGuard = () => {
    document.removeEventListener("click", guard, true);
    window.clearTimeout(timeout);
    removeOutsideClickGuard = undefined;
  };
}

function DialogContent({ children, onPointerDownOutside, ...props }: ComponentProps<typeof BaseDialogContent>) {
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null);
  const setPortalContainerRef = useCallback((element: HTMLDivElement | null) => setPortalContainer(element), []);
  return (
    <SelectPortalContext.Provider value={portalContainer}>
      <BaseDialogContent
        {...props}
        ref={setPortalContainerRef}
        onPointerDownOutside={(event) => {
          onPointerDownOutside?.(event);
          if (!event.defaultPrevented) preventOutsideClickThrough();
        }}
      >
        {children}
      </BaseDialogContent>
    </SelectPortalContext.Provider>
  );
}

function AlertDialogContent({ children, ...props }: ComponentProps<typeof BaseAlertDialogContent>) {
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null);
  const setPortalContainerRef = useCallback((element: HTMLDivElement | null) => setPortalContainer(element), []);
  return (
    <SelectPortalContext.Provider value={portalContainer}>
      <BaseAlertDialogContent {...props} ref={setPortalContainerRef}>
        {children}
      </BaseAlertDialogContent>
    </SelectPortalContext.Provider>
  );
}

export * from "@/components/ui/alert-dialog";
export * from "@/components/ui/dialog";
export { AlertDialogContent, DialogContent };
