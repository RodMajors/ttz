"use client";

import { type HTMLMotionProps, motion } from "motion/react";
import type { ReactNode } from "react";

type MotionRevealProps = Omit<HTMLMotionProps<"div">, "children" | "initial" | "whileInView" | "variants"> & {
  children: ReactNode;
  delay?: number;
  once?: boolean;
};

export function MotionReveal({ children, delay = 0, once = true, ...props }: MotionRevealProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once, amount: 0.12 }}
      transition={{ duration: 0.42, ease: "easeOut", delay }}
      {...props}
    >
      {children}
    </motion.div>
  );
}

type MotionMainProps = Omit<HTMLMotionProps<"main">, "children" | "initial" | "whileInView"> & {
  children: ReactNode;
  delay?: number;
};

export function MotionMain({ children, delay = 0, ...props }: MotionMainProps) {
  return (
    <motion.main
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.38, ease: "easeOut", delay }}
      {...props}
    >
      {children}
    </motion.main>
  );
}
