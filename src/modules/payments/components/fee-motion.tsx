"use client";

import { ViewTransition, type ReactNode } from "react";
import "@/components/fees/fees-motion.css";

/** A fee plan's row (or card) and its page share a name, so one grows into the other and back. */
export function PlanMorph({ planId, children }: { planId: string; children: ReactNode }) {
  return (
    <ViewTransition name={`fee-plan-${planId}`} share="fee-morph" default="none">
      {children}
    </ViewTransition>
  );
}
