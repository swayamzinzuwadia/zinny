/**
 * One word and one tone for every state, everywhere (section 6.3 of the admin redesign).
 * Badges, rows and banners ask `statusTone()` rather than choosing words or colours
 * themselves, so "Trial" never shows on one page and "Active" on the next for the same thing.
 *
 *   brand    good, active, done
 *   gold     now, or waiting for you (only the uses in GOLD_USES)
 *   info     scheduled, or waiting on someone else
 *   warn     needs attention soon
 *   danger   wrong or blocked
 *   neutral  plain facts
 *
 * Plain module: no React, safe on the server and the client.
 */

export type Tone = "neutral" | "brand" | "gold" | "info" | "warn" | "danger";

export const TONES: readonly Tone[] = ["neutral", "brand", "gold", "info", "warn", "danger"];

type Entry = {
  word: string;
  tone: Tone;
  /** How a detail joins the word: "Trial, ends 7 Dec", "Off sale: no seats left", "Ends 24 Dec". */
  join?: ", " | ": " | " ";
  /** A pulsing dot goes with it (Live now). */
  pulse?: boolean;
  /** Shown struck through (a cancelled class's time). */
  struck?: boolean;
};

/** Keyed by the state's value in the data where one exists (seller_state, order_status…). */
export const STATUS = {
  institute: {
    active: { word: "Active", tone: "brand" },
    trial: { word: "Trial", tone: "info", join: ", " },
    frozen: { word: "Frozen", tone: "warn" },
    suspended: { word: "Suspended", tone: "danger" },
    archived: { word: "Archived", tone: "neutral" },
  },
  licence: {
    /** "Ends 24 Dec". */
    ends: { word: "Ends", tone: "neutral", join: " " },
    /** "Ends 24 Dec, in 19 days": within 30 days of the end. */
    ending: { word: "Ends", tone: "warn", join: " " },
    ended: { word: "Ended", tone: "danger" },
    none: { word: "No licence", tone: "warn" },
    over_cap: { word: "Over cap", tone: "warn" },
  },
  /** seller_state. The institute's own words; Zinny's side reads `applied` as "To review". */
  seller: {
    off: { word: "Not selling", tone: "neutral" },
    applied: { word: "Applied", tone: "info" },
    approved: { word: "Selling", tone: "brand" },
    paused: { word: "Paused by Zinny", tone: "danger" },
    declined: { word: "Not approved", tone: "warn" },
  },
  listing: {
    live: { word: "On sale", tone: "brand" },
    in_review: { word: "In review", tone: "info" },
    changes_needed: { word: "Changes needed", tone: "warn" },
    paused: { word: "Paused", tone: "neutral" },
    off_sale: { word: "Off sale", tone: "neutral", join: ": " },
    taken_down: { word: "Taken down", tone: "danger" },
    removed: { word: "Removed", tone: "neutral" },
  },
  /** course_status. A draft isn't in the catalogue yet; an archived course has left the lists. */
  course: {
    draft: { word: "Draft", tone: "neutral" },
    published: { word: "Published", tone: "brand" },
    archived: { word: "Archived", tone: "neutral" },
  },
  batch: {
    upcoming: { word: "Upcoming", tone: "info" },
    running: { word: "Running", tone: "brand" },
    full: { word: "Full", tone: "neutral" },
    closed: { word: "Enrolment closed", tone: "neutral" },
    ended: { word: "Ended", tone: "neutral" },
    archived: { word: "Archived", tone: "neutral" },
  },
  class: {
    upcoming: { word: "Upcoming", tone: "neutral" },
    opens_soon: { word: "Opens soon", tone: "info" },
    /** Students can already join: the joining window has opened, the class hasn't started. */
    open: { word: "Opening", tone: "info" },
    live: { word: "Live now", tone: "gold", pulse: true },
    ended: { word: "Ended", tone: "neutral" },
    not_recorded: { word: "Not recorded", tone: "warn" },
    cancelled: { word: "Cancelled", tone: "neutral", struck: true },
    moved: { word: "Moved", tone: "neutral" },
    extra: { word: "Extra", tone: "neutral" },
  },
  /** A student's seat in a batch (the roster). Gold only while a seat is held for someone paying: "waiting", right now. */
  seat: {
    active: { word: "Active", tone: "brand" },
    held: { word: "Paying now", tone: "gold" },
    approved: { word: "Accepted, not paid", tone: "info" },
    completed: { word: "Completed", tone: "neutral" },
  },
  register: {
    /** Only once the class has ended; before that there is nothing to take. */
    not_taken: { word: "Not taken", tone: "warn" },
    taken: { word: "Taken", tone: "brand" },
    locked: { word: "Locked", tone: "neutral" },
  },
  /** order_status, plus part refunds. */
  order: {
    pending: { word: "Waiting for payment", tone: "neutral" },
    abandoned: { word: "Abandoned", tone: "neutral" },
    paid: { word: "Paid", tone: "brand" },
    failed: { word: "Failed", tone: "neutral" },
    expired: { word: "Expired", tone: "neutral" },
    refund_due: { word: "Refund due", tone: "warn" },
    refunded: { word: "Refunded", tone: "neutral" },
    part_refunded: { word: "Part refunded", tone: "neutral" },
  },
  /** A fee instalment or an invoice. */
  fee: {
    unpaid: { word: "Unpaid", tone: "neutral" },
    due_today: { word: "Due today", tone: "warn" },
    overdue: { word: "Overdue", tone: "danger" },
    paid: { word: "Paid", tone: "brand" },
    cancelled: { word: "Cancelled", tone: "neutral" },
  },
  /** A scheduled job, or a message being delivered. */
  job: {
    working: { word: "Working", tone: "brand" },
    sent: { word: "Sent", tone: "brand" },
    running: { word: "Running", tone: "info" },
    queued: { word: "Queued", tone: "info" },
    failing: { word: "Failing", tone: "danger" },
    failed: { word: "Failed", tone: "danger" },
    late: { word: "Late", tone: "warn" },
    never_ran: { word: "Never ran here", tone: "warn" },
    skipped: { word: "Skipped", tone: "neutral" },
  },
  /** A person's account: signed in at least once, or invited and not yet in. */
  account: {
    active: { word: "Active", tone: "brand" },
    invited: { word: "Invited", tone: "info" },
  },
  /** Someone asking the institute: to join with its code, for a seat (admin redesign part 12a). */
  request: {
    waiting: { word: "Waiting", tone: "info" },
    accepted: { word: "Accepted", tone: "brand" },
    declined: { word: "Declined", tone: "neutral" },
  },
  /** A refund sent through the payment gateway (part 12b). */
  refund: {
    requested: { word: "Waiting for Razorpay", tone: "info" },
    pending: { word: "Processing", tone: "info" },
    processed: { word: "Refunded", tone: "neutral" },
    failed: { word: "Failed", tone: "danger" },
  },
  /** An issued certificate (part 12a, the student page). */
  certificate: {
    valid: { word: "Valid", tone: "brand" },
    expired: { word: "Expired", tone: "neutral" },
    revoked: { word: "Revoked", tone: "danger" },
  },
  /** A course poll (part 12d, Courses › Polls). "Voting open", since a bare "Open" is support mode's word, in gold. */
  poll: {
    upcoming: { word: "Opens later", tone: "info" },
    open: { word: "Voting open", tone: "brand" },
    closed: { word: "Closed", tone: "neutral" },
  },
  /** Zinny's support mode inside an institute. */
  support: {
    /** "Open, 1 h 20 min left". */
    open: { word: "Open", tone: "gold", join: ", " },
    ended: { word: "Ended", tone: "neutral" },
    timed_out: { word: "Timed out", tone: "neutral" },
  },
} as const satisfies Record<string, Record<string, Entry>>;

/** Words Zinny's own screens use instead, where Zinny is the one who has to act. */
const ON_ZINNY_SIDE: { [K in StatusKind]?: { [S in StateOf<K>]?: Entry } } = {
  seller: { applied: { word: "To review", tone: "gold" } },
};

export type StatusKind = keyof typeof STATUS;
export type StateOf<K extends StatusKind> = keyof (typeof STATUS)[K] & string;

/**
 * The only places gold may appear as a status (section 6.3): a class live now, a seat held while
 * someone pays, a seller application waiting for Zinny, and Zinny's support mode while it is open.
 */
export const GOLD_USES: readonly string[] = ["class.live", "seat.held", "seller.applied (Zinny's side)", "support.open"];

export type Status = {
  /** The state's one word: "Trial". */
  word: string;
  /** The word with its detail: "Trial, ends 7 Dec". Equal to `word` without a detail. */
  label: string;
  tone: Tone;
  /** The badge shows a pulsing dot (Live now). */
  pulse: boolean;
  /** The time it belongs to is struck through (a cancelled class). */
  struck: boolean;
};

const humanise = (state: string) => {
  const words = state.replace(/[_-]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "Unknown";
};

/**
 * The word and tone for a state: `statusTone("seller", "declined")` is "Not approved" in warn.
 * `detail` adds the specifics ("ends 7 Dec"); `side: "zinny"` gives the words Zinny's own
 * screens use ("To review" for an application). A state the table doesn't know reads as
 * itself, in neutral, so a new state never shows up in a colour that means something.
 */
export function statusTone<K extends StatusKind>(kind: K, state: StateOf<K> | (string & {}), opts: { detail?: string; side?: "institute" | "zinny" } = {}): Status {
  const table = STATUS[kind] as Record<string, Entry>;
  const own = Object.prototype.hasOwnProperty.call(table, state) ? table[state] : undefined;
  const zinny = opts.side === "zinny" ? (ON_ZINNY_SIDE[kind] as Record<string, Entry> | undefined)?.[state] : undefined;
  const entry: Entry = zinny ?? own ?? { word: humanise(state), tone: "neutral" };
  const detail = opts.detail?.trim();
  return {
    word: entry.word,
    label: detail ? `${entry.word}${entry.join ?? ", "}${detail}` : entry.word,
    tone: entry.tone,
    pulse: !!entry.pulse,
    struck: !!entry.struck,
  };
}

/** Every state of every kind, with Zinny's own words too: for the kit page and the tests. */
export function allStatuses(): { kind: StatusKind; state: string; side: "institute" | "zinny"; status: Status }[] {
  const out: { kind: StatusKind; state: string; side: "institute" | "zinny"; status: Status }[] = [];
  for (const kind of Object.keys(STATUS) as StatusKind[]) {
    for (const state of Object.keys(STATUS[kind])) {
      out.push({ kind, state, side: "institute", status: statusTone(kind, state) });
      if ((ON_ZINNY_SIDE[kind] as Record<string, Entry> | undefined)?.[state]) out.push({ kind, state, side: "zinny", status: statusTone(kind, state, { side: "zinny" }) });
    }
  }
  return out;
}
