"use client";

import { useRef, useState } from "react";
import { ButtonLabel, actionClass, cx, inputClass } from "../ui";
import { useLeaving } from "./use-leaving";
import "./fees-motion.css";

type Row = { key: number; percent: string; afterDays: string };

const asNumber = (v: string) => {
  const n = Number(v.replace(/[%\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/**
 * The parts of an instalment template: each a share of the fee and the days after the seat
 * it falls due. Posts them as JSON in `parts` (read by `partsFrom`); the service checks
 * them again. The total shows as it is typed, in gold until it comes to 100%.
 */
export function PartsEditor({ initial }: { initial: { percent: number; afterDays: number }[] }) {
  // Keys for new rows start after the first ones (one row when there were none).
  const next = useRef(Math.max(initial.length, 1));
  const [rows, setRows] = useState<Row[]>(() =>
    (initial.length ? initial : [{ percent: 100, afterDays: 0 }]).map((p, i) => ({ key: i, percent: String(p.percent), afterDays: String(p.afterDays) })),
  );
  const [arrived, setArrived] = useState<number | null>(null);
  const { leaving, leave } = useLeaving((key) => setRows((rs) => rs.filter((x) => x.key !== key)));
  const live = rows.filter((r) => !leaving.includes(r.key));
  const total = Math.round(live.reduce((n, r) => n + asNumber(r.percent), 0) * 100) / 100;
  const whole = total === 100;

  const set = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  function add() {
    const last = rows[rows.length - 1];
    const key = next.current++;
    const left = Math.max(0, Math.round((100 - total) * 100) / 100);
    setRows((rs) => [...rs, { key, percent: left > 0 ? String(left) : "", afterDays: String(last ? asNumber(last.afterDays) + 30 : 0) }]);
    setArrived(key);
  }

  return (
    <div className="space-y-2">
      <input type="hidden" name="parts" value={JSON.stringify(live.map((r) => ({ percent: r.percent, afterDays: r.afterDays })))} />
      <div className="hidden grid-cols-[2.5rem_1fr_1fr_auto] gap-3 px-1 text-[12px] text-muted sm:grid">
        <span>Part</span>
        <span>Share of the fee (%)</span>
        <span>Falls due, days after the seat</span>
        <span className="w-[5.5rem]" />
      </div>
      <ol className="space-y-2">
        {rows.map((r, i) => (
          <li key={r.key} className={cx("grid grid-cols-[2.5rem_1fr_1fr] items-center gap-3 sm:grid-cols-[2.5rem_1fr_1fr_auto]", r.key === arrived && "pop-in", leaving.includes(r.key) && "fee-row-leave")}>
            <span className="tabular text-[14px] text-muted">{i + 1}</span>
            <input
              aria-label={`Part ${i + 1}: share of the fee in percent`}
              inputMode="decimal"
              value={r.percent}
              onChange={(e) => set(r.key, { percent: e.target.value })}
              className={inputClass}
            />
            <input
              aria-label={`Part ${i + 1}: days after the seat`}
              inputMode="numeric"
              value={r.afterDays}
              onChange={(e) => set(r.key, { afterDays: e.target.value })}
              className={inputClass}
            />
            <button
              type="button"
              disabled={live.length === 1}
              onClick={() => leave(r.key)}
              className={cx(actionClass("Remove"), "col-start-2 justify-self-start sm:col-start-auto")}
            >
              <ButtonLabel>Remove</ButtonLabel>
            </button>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <button type="button" onClick={add} className={actionClass("Add a part")}>
          <ButtonLabel>Add a part</ButtonLabel>
        </button>
        <span aria-live="polite" className={cx("rounded-full px-2.5 py-0.5 text-[13px] font-medium", whole ? "bg-brand-soft text-brand-strong" : "bg-gold-soft text-gold-strong")}>
          {whole ? "Adds up to 100%" : `Adds up to ${total.toLocaleString("en-IN")}%, ${total < 100 ? `${(Math.round((100 - total) * 100) / 100).toLocaleString("en-IN")}% short` : `${(Math.round((total - 100) * 100) / 100).toLocaleString("en-IN")}% over`}`}
        </span>
      </div>
      <p className="text-[12px] text-muted">The first part usually falls due on the day of the seat (0 days). Each part after it falls due later than the one before.</p>
    </div>
  );
}
