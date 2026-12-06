"use client";

import { useState } from "react";
import { ButtonLabel, actionClass } from "@/components/ui";
import { toast } from "@/components/toast";

/** Copies a class's join link, for pasting into a group chat; says so in a toast. */
export function CopyLinkButton({ url, label = "Copy the join link" }: { url: string; label?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <button
        type="button"
        className={actionClass("Copy")}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setFailed(false);
            toast("Join link copied.");
          } catch {
            setFailed(true);
          }
        }}
      >
        <ButtonLabel icon="copy">{label}</ButtonLabel>
      </button>
      {failed && <p className="text-meta text-danger">This browser didn&apos;t allow copying. Select the link above and copy it.</p>}
    </>
  );
}
