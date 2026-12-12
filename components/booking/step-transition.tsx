"use client";

import * as React from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";

/**
 * Short cross-fade between wizard steps. Opacity only on purpose: a transform
 * on an ancestor would break the fixed mobile ActionBar. Reduced motion is
 * respected through MotionConfig.
 */
export function StepTransition({
  stepKey,
  children,
}: {
  stepKey: string | number;
  children: React.ReactNode;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={stepKey}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </MotionConfig>
  );
}
