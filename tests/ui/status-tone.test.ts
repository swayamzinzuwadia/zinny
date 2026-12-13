/**
 * One word and one tone per state, everywhere (section 6.3 of docs/v2/admin-redesign.md), and
 * gold only where the redesign allows it.
 */
import { describe, expect, it } from "vitest";
import { GOLD_USES, STATUS, TONES, allStatuses, statusTone, type StatusKind } from "@/components/status";

const statuses = allStatuses();

/**
 * Words whose tone depends on the thing they describe, as the redesign's table sets them: an
 * ended licence is a problem, an ended class is a fact; a failed job is wrong, a failed
 * payment is the buyer's; a running job is waiting, a running batch is good.
 */
const TONE_BY_THING = new Set(["Ended", "Failed", "Running", "Upcoming"]);

describe("statusTone", () => {
  it("gives every state a word and one of the six tones", () => {
    expect(statuses.length).toBeGreaterThan(50);
    for (const { kind, state, status } of statuses) {
      expect(status.word.trim(), `${kind}.${state}`).not.toBe("");
      expect(TONES, `${kind}.${state}`).toContain(status.tone);
      // Sentence case: a capital first letter, the rest as written.
      expect(status.word[0], `${kind}.${state}`).toBe(status.word[0].toUpperCase());
      expect(status.word, `${kind}.${state}`).not.toBe(status.word.toUpperCase());
    }
  });

  it("gives each word one tone within a kind of thing", () => {
    for (const kind of Object.keys(STATUS) as StatusKind[]) {
      const seen = new Map<string, string>();
      for (const s of statuses.filter((x) => x.kind === kind)) {
        // "Ends 24 Dec" is neutral and "Ends 24 Dec, in 19 days" is warn: the detail tells them apart.
        if (kind === "licence" && s.status.word === "Ends") continue;
        const before = seen.get(s.status.word);
        expect(before === undefined || before === s.status.tone, `${kind}: "${s.status.word}" is ${before} and ${s.status.tone}`).toBe(true);
        seen.set(s.status.word, s.status.tone);
      }
    }
  });

  it("gives each word one tone everywhere, apart from the few the table sets by thing", () => {
    const tones = new Map<string, Set<string>>();
    for (const { status } of statuses) {
      if (status.word === "Ends") continue;
      tones.set(status.word, (tones.get(status.word) ?? new Set()).add(status.tone));
    }
    const mixed = [...tones].filter(([, t]) => t.size > 1).map(([w]) => w);
    expect(mixed.sort()).toEqual([...TONE_BY_THING].sort());
  });

  it("uses gold only for Live now, a seat held while someone pays, To review on Zinny's side and an open support session", () => {
    const gold = statuses.filter((s) => s.status.tone === "gold").map((s) => `${s.kind}.${s.state}${s.side === "zinny" ? " (Zinny's side)" : ""}`);
    expect(gold.sort()).toEqual(["class.live", "seat.held", "seller.applied (Zinny's side)", "support.open"]);
    expect(GOLD_USES).toEqual(["class.live", "seat.held", "seller.applied (Zinny's side)", "support.open"]);
    // Never gold: warnings, plan or trial badges, "Full".
    expect(statusTone("institute", "trial").tone).not.toBe("gold");
    expect(statusTone("batch", "full").tone).not.toBe("gold");
    expect(statusTone("licence", "ending").tone).toBe("warn");
  });

  it("only Live now pulses, and only a cancelled class is struck through", () => {
    expect(statuses.filter((s) => s.status.pulse).map((s) => `${s.kind}.${s.state}`)).toEqual(["class.live"]);
    expect(statuses.filter((s) => s.status.struck).map((s) => `${s.kind}.${s.state}`)).toEqual(["class.cancelled"]);
  });
});

describe("the words in the redesign's table", () => {
  const words = (kind: StatusKind, side: "institute" | "zinny" = "institute") =>
    Object.fromEntries(statuses.filter((s) => s.kind === kind && s.side === side).map((s) => [s.state, `${s.status.word} (${s.status.tone})`]));

  it("institutes", () => {
    expect(words("institute")).toEqual({ active: "Active (brand)", trial: "Trial (info)", frozen: "Frozen (warn)", suspended: "Suspended (danger)", archived: "Archived (neutral)" });
  });

  it("sellers, as the institute and as Zinny see them", () => {
    expect(words("seller")).toEqual({
      off: "Not selling (neutral)",
      applied: "Applied (info)",
      approved: "Selling (brand)",
      paused: "Paused by Zinny (danger)",
      declined: "Not approved (warn)",
    });
    expect(words("seller", "zinny")).toEqual({ applied: "To review (gold)" });
    // Zinny's side only changes the application waiting for Zinny.
    expect(statusTone("seller", "approved", { side: "zinny" })).toEqual(statusTone("seller", "approved"));
  });

  it("licences, listings and batches", () => {
    expect(words("licence")).toEqual({ ends: "Ends (neutral)", ending: "Ends (warn)", ended: "Ended (danger)", none: "No licence (warn)", over_cap: "Over cap (warn)" });
    expect(words("listing")).toEqual({
      live: "On sale (brand)",
      in_review: "In review (info)",
      changes_needed: "Changes needed (warn)",
      paused: "Paused (neutral)",
      off_sale: "Off sale (neutral)",
      taken_down: "Taken down (danger)",
      removed: "Removed (neutral)",
    });
    expect(words("batch")).toEqual({
      upcoming: "Upcoming (info)",
      running: "Running (brand)",
      full: "Full (neutral)",
      closed: "Enrolment closed (neutral)",
      ended: "Ended (neutral)",
      archived: "Archived (neutral)",
    });
  });

  it("classes, seats, registers, orders and fees", () => {
    expect(words("class")).toEqual({
      upcoming: "Upcoming (neutral)",
      opens_soon: "Opens soon (info)",
      open: "Opening (info)",
      live: "Live now (gold)",
      ended: "Ended (neutral)",
      not_recorded: "Not recorded (warn)",
      cancelled: "Cancelled (neutral)",
      moved: "Moved (neutral)",
      extra: "Extra (neutral)",
    });
    expect(words("seat")).toEqual({ active: "Active (brand)", held: "Paying now (gold)", approved: "Accepted, not paid (info)", completed: "Completed (neutral)" });
    expect(words("register")).toEqual({ not_taken: "Not taken (warn)", taken: "Taken (brand)", locked: "Locked (neutral)" });
    expect(words("order")).toEqual({
      pending: "Waiting for payment (neutral)",
      abandoned: "Abandoned (neutral)",
      paid: "Paid (brand)",
      failed: "Failed (neutral)",
      expired: "Expired (neutral)",
      refund_due: "Refund due (warn)",
      refunded: "Refunded (neutral)",
      part_refunded: "Part refunded (neutral)",
    });
    expect(words("fee")).toEqual({ unpaid: "Unpaid (neutral)", due_today: "Due today (warn)", overdue: "Overdue (danger)", paid: "Paid (brand)", cancelled: "Cancelled (neutral)" });
  });

  it("jobs, support sessions and accounts", () => {
    expect(words("job")).toEqual({
      working: "Working (brand)",
      sent: "Sent (brand)",
      running: "Running (info)",
      queued: "Queued (info)",
      failing: "Failing (danger)",
      failed: "Failed (danger)",
      late: "Late (warn)",
      never_ran: "Never ran here (warn)",
      skipped: "Skipped (neutral)",
    });
    expect(words("support")).toEqual({ open: "Open (gold)", ended: "Ended (neutral)", timed_out: "Timed out (neutral)" });
    expect(words("account")).toEqual({ active: "Active (brand)", invited: "Invited (info)" });
  });
});

describe("details and unknown states", () => {
  it("joins a detail the way each state reads", () => {
    expect(statusTone("institute", "trial", { detail: "ends 7 Dec" }).label).toBe("Trial, ends 7 Dec");
    expect(statusTone("licence", "ends", { detail: "24 Dec" }).label).toBe("Ends 24 Dec");
    expect(statusTone("licence", "ending", { detail: "24 Dec, in 19 days" }).label).toBe("Ends 24 Dec, in 19 days");
    expect(statusTone("listing", "off_sale", { detail: "no seats left" }).label).toBe("Off sale: no seats left");
    expect(statusTone("support", "open", { detail: "1 h 20 min left" }).label).toBe("Open, 1 h 20 min left");
    expect(statusTone("batch", "full").label).toBe("Full");
    expect(statusTone("batch", "full", { detail: "  " }).label).toBe("Full");
  });

  it("shows a state it doesn't know as itself, in neutral", () => {
    expect(statusTone("batch", "draft")).toMatchObject({ word: "Draft", tone: "neutral", pulse: false });
    expect(statusTone("order", "partially_refunded_twice")).toMatchObject({ word: "Partially refunded twice", tone: "neutral" });
    expect(statusTone("job", "")).toMatchObject({ word: "Unknown", tone: "neutral" });
    // Not a way into the object's own properties.
    expect(statusTone("batch", "constructor")).toMatchObject({ word: "Constructor", tone: "neutral" });
    expect(statusTone("batch", "toString").tone).toBe("neutral");
  });
});
