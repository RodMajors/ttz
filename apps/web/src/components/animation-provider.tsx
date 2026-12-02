"use client";

import { MotionConfig } from "motion/react";
import type { ReactNode } from "react";

export function AnimationProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
