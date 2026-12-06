import type { ZinnyModule } from "@/contracts/module";
import { apiRoutes } from "./api";
import { countArrivals } from "./arrivals";
import { ArrivalsQueue } from "./components/arrivals-queue";
import { pruneEvents } from "./events";
import { seed } from "./seed";

/**
 * connect: the website connection (v2 first release, step 2). The four calls an institute's
 * own website makes, the courses that match themselves, Arrivals, the Website connection
 * settings page and the student's first visit. Brief: .claude/agents/v2-connect.md; the API
 * for whoever builds the website's side: docs/v2/api.md.
 */
const connect: ZinnyModule = {
  id: "connect",
  apiRoutes,
  dashboardCards: [
    {
      // "Needs you" on the dashboard: who paid on the website and has no seat yet.
      key: "arrivals",
      order: 50,
      action: "user.admit",
      component: () => null,
      async needsYou({ actor, uni }) {
        const n = await countArrivals(actor);
        if (!n) return [];
        return [
          {
            key: "arrivals",
            text: `${n} ${n === 1 ? "student is" : "students are"} waiting for a seat`,
            detail: "They paid on your website",
            href: `/${uni}/admin/users/admissions?queue=paid`,
            link: "Place students",
            tone: "warn",
          },
        ];
      },
    },
  ],
  // People › Admissions (admin redesign 4.5): who paid on the website and has no seat yet.
  admissionsQueues: [{ key: "paid", label: "Paid, no seat yet", order: 100, action: "user.admit", count: ({ actor }) => countArrivals(actor), component: ArrivalsQueue }],
  seed,
  jobs: [
    {
      // Sentences about what arrived are kept for 90 days.
      id: "connect.prune",
      every: "day",
      async run(actor) {
        await pruneEvents(actor);
      },
    },
  ],
};

export default connect;
