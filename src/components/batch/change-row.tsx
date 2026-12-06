"use client";

import { ViewTransition, type ReactNode } from "react";
import "@/components/fees/fees-motion.css";

/** One change to a batch's classes in its list: it scales and fades out when taken back, and the rest glide up. */
export function ChangeRow({ id, children }: { id: string; children: ReactNode }) {
  return (
    <ViewTransition name={`change-${id}`} enter="fee-arrive" exit="fee-leave" update="fee-move" default="none">
      <li className="flex flex-wrap items-start justify-between gap-2 py-2.5 first:pt-0 last:pb-0">{children}</li>
    </ViewTransition>
  );
}
