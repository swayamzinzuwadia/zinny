/**
 * Zinny's decision on a seller refreshes every page that shows the institute's marketplace
 * (admin redesign, part 1, from the review): the marketplace, the Zinny panel, and the
 * institute's own website, whose home is cached for minutes and shows its marketplace shelf.
 * Without it, a paused seller's courses stay on its website, linking to pages that are gone.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const revalidated = vi.hoisted(() => [] as string[]);
vi.mock("next/cache", async (original) => ({
  ...(await original<typeof import("next/cache")>()),
  revalidatePath: (path: string) => void revalidated.push(path),
}));
// The action reads the signed-in Zinny team member from the session; the test hands one in.
const signedIn = vi.hoisted(() => ({ actor: null as unknown }));
vi.mock("@/server/context", async (original) => ({
  ...(await original<typeof import("@/server/context")>()),
  platformContext: async () => signedIn.actor,
}));

const { closeDb } = await import("@/db/client");
const { decideSellerAction } = await import("@/modules/marketplace/actions");
const { applyToSell } = await import("@/modules/marketplace/seller");
const { cast, sellerRow, setSeller } = await import("./helpers");

afterAll(closeDb);

beforeEach(() => {
  revalidated.length = 0;
});

/** Runs the action as the form posts it; it ends by sending Zinny back to the seller page. */
async function decide(fields: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  const outcome = await decideSellerAction(null, form).then(
    (state) => ({ state }),
    (thrown: { digest?: string }) => ({ redirect: String(thrown?.digest ?? thrown) }),
  );
  return outcome;
}

describe("a decision on a seller", () => {
  it("refreshes the institute's website along with the marketplace and the Zinny panel: Pause selling", async () => {
    const x = await cast("Refresh U");
    await setSeller(x.uni.id, "approved");
    signedIn.actor = x.superAdmin;
    const outcome = await decide({ universityId: x.uni.id, from: "approved", to: "paused", note: "Buyers report missing lessons.", confirm: x.uni.slug });
    expect(outcome).toMatchObject({ redirect: expect.stringContaining(`/platform/marketplace/sellers/${x.uni.id}?done=pause`) });
    expect((await sellerRow(x.uni.id))?.state).toBe("paused");
    expect(revalidated).toEqual(expect.arrayContaining([`/site/${x.uni.slug}`, "/marketplace", "/platform"]));
  });

  it("and when it approves an application, sending back the answers Zinny read", async () => {
    const x = await cast("Refresh Approve U");
    const app = await applyToSell(x.admin, {
      storefrontName: "Refresh College",
      about: "We teach accounting, GST and Tally to shop owners and accountants in training. ".repeat(2),
      sells: "both",
      subjects: "GST",
      contactName: "Kavita Menon",
      contactPhone: "98200 55555",
      contactEmail: "kavita@refresh.edu",
      agreed: true,
    });
    signedIn.actor = x.superAdmin;
    const stale = await decide({ universityId: x.uni.id, from: "applied", to: "approved", review: "first", applicationId: "", applicationAt: "" });
    expect(stale).toMatchObject({ state: { error: expect.stringContaining("changed its application") } });
    expect(revalidated).toEqual([]);
    const outcome = await decide({ universityId: x.uni.id, from: "applied", to: "approved", review: "first", applicationId: app.id, applicationAt: app.updatedAt.toISOString() });
    expect(outcome).toMatchObject({ redirect: expect.stringContaining("done=approve") });
    expect(revalidated).toEqual(expect.arrayContaining([`/site/${x.uni.slug}`]));
  });
});
