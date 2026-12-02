import type { ZinnyModule } from "@/contracts/module";
import { apiRoutes } from "./api";
import { pruneEvents } from "./events";

/**
 * connect: the website connection (v2 first release, step 2). The four calls an institute's
 * own website makes, the courses that match themselves, Arrivals, the Website connection
 * settings page and the student's first visit. Brief: .claude/agents/v2-connect.md; the API
 * for whoever builds the website's side: docs/v2/api.md.
 */
const connect: ZinnyModule = {
  id: "connect",
  apiRoutes,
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
