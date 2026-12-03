/**
 * Core's own scheduled jobs (contracts.md section 5). They run through the same
 * runner as module jobs: once per university, as that university's system actor.
 */
import type { Job } from "@/contracts/module";
import { facultyExpiryAlerts } from "./services/batches";
import { pruneIdempotency } from "./api/idempotency";
import { pruneSignInLinks } from "./auth/sign-in-links";
import { expireStaleHolds } from "./services/enrolment";
import { withTenant } from "./tenant";

export const CORE_JOBS: Job[] = [
  {
    // Release seat holds that ran out, warn HODs about visiting faculty whose access ends
    // before their batch does, and clear old answers kept for retried API calls.
    // Formerly /api/jobs/daily.
    id: "core.daily-housekeeping",
    every: "day",
    async run(actor) {
      await withTenant(actor, (tx) => expireStaleHolds(tx));
      await facultyExpiryAlerts(actor, 14);
      // Answers kept for retried API calls are only good for a day.
      await pruneIdempotency(actor);
      // One-time sign-in links die after a minute; a day on, their rows go too.
      await pruneSignInLinks(actor);
    },
  },
];
