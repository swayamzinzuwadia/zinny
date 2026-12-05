"use client";

import { useId, useState } from "react";
import { cx, inputClass } from "@/components/ui";

/**
 * A text box with its length counted as you type ("312 of 600"), for answers with a length
 * range. The count turns red outside the range, and the hint says what fits. It counts
 * characters as the server and the database do, so an emoji is one, not two.
 */
export function CountedTextarea({ name, label, hint, min, max, defaultValue = "" }: { name: string; label: string; hint: string; min: number; max: number; defaultValue?: string }) {
  const [text, setText] = useState(defaultValue);
  const id = useId();
  const n = [...text.trim()].length;
  const outside = n > 0 && (n < min || n > max);
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-medium">
          {label}
        </label>
        <span className={cx("tabular text-[12px]", outside ? "text-danger" : "text-muted")} aria-live="polite">
          {n} of {max}
        </span>
      </div>
      <textarea
        id={id}
        name={name}
        required
        // The browser counts an emoji as two, so its limits are only set where they can never
        // stop a text that fits: a character is one or two of its units. The count above, and
        // the server, check the real range.
        minLength={min}
        maxLength={max * 2}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-describedby={`${id}-hint`}
        className={cx(inputClass, "h-auto min-h-28 py-2.5 text-[14px] leading-relaxed")}
      />
      <span id={`${id}-hint`} className="mt-1 block text-[12px] text-muted">
        {hint}
      </span>
    </div>
  );
}
