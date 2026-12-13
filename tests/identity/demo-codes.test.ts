/**
 * Demo mode (ZINNY_DEMO=1): a demo site has no email or SMS provider, so the reset link and
 * texted codes come back to the screen. Never otherwise, not even in development.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb } from "@/db/client";
import { setTestModules } from "@/server/registry";
import { requestPasswordReset, resendPhoneCode, startPhoneSignIn, verifyPhoneCode } from "@/modules/identity/auth";
import { demoCodesShown } from "@/modules/identity/cookies";
import { setPhoneSignIn } from "@/modules/identity/settings";
import { makeUniversity, makeUser, person } from "../fixtures";
import { codeIn, inlineDefer, later, resetOutbox, setPhone, useIdentityOnly } from "./helpers";

beforeAll(() => useIdentityOnly());
beforeEach(() => resetOutbox());
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  setTestModules([]);
  await closeDb();
});

let seq = 0;
const freshPhone = () => `+9197${String(Date.now() % 1_000_000).padStart(6, "0")}${String(++seq % 100).padStart(2, "0")}`;
const ip = () => `10.9.${seq % 250}.${++seq % 250}`;

async function phoneMember() {
  const uni = await makeUniversity("Demo Codes U");
  const admin = await (await person("Admin Demo", "institute_admin", { universityId: uni.id })).actor();
  await setPhoneSignIn(admin, true);
  const p = await person("Demo Dev", "student", { universityId: uni.id });
  const phone = freshPhone();
  await setPhone(p.user.id, phone);
  return { uni, phone };
}

describe("demo codes on screen", () => {
  it("are on only with ZINNY_DEMO=1", () => {
    expect(demoCodesShown({ ZINNY_DEMO: "1" } as unknown as NodeJS.ProcessEnv)).toBe(true);
    expect(demoCodesShown({} as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(demoCodesShown({ ZINNY_DEMO: "0", NODE_ENV: "development" } as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(demoCodesShown({ ZINNY_DEMO: "true", NODE_ENV: "production" } as unknown as NodeJS.ProcessEnv)).toBe(false);
  });

  it("never return a reset link without ZINNY_DEMO=1", async () => {
    vi.stubEnv("ZINNY_DEMO", "");
    const u = await makeUser("Plain Reset");
    const d = inlineDefer();
    const r = await requestPasswordReset({ email: u.email, ip: ip(), defer: d.defer });
    expect(r).toEqual({ status: "sent" });
    expect(JSON.stringify(r)).not.toContain("/reset/");
    await d.flush();
  });

  it("return a working reset link with ZINNY_DEMO=1, and none for an unknown email", async () => {
    vi.stubEnv("ZINNY_DEMO", "1");
    const u = await makeUser("Demo Reset");
    const r = await requestPasswordReset({ email: u.email, ip: ip(), defer: () => {} });
    expect(r.status).toBe("sent");
    expect(r.status === "sent" && r.demoLink).toMatch(/^\/reset\/[A-Za-z0-9_-]{43}$/);
    const none = await requestPasswordReset({ email: `nobody.${u.id}@nowhere.test`, ip: ip(), defer: () => {} });
    expect(none).toEqual({ status: "sent" });
  });

  it("never put a Zinny team account's reset link on screen, even in demo mode", async () => {
    vi.stubEnv("ZINNY_DEMO", "1");
    const sa = await person("Demo Super", "super_admin", {});
    const r = await requestPasswordReset({ email: sa.user.email, ip: ip(), defer: () => {} });
    expect(r).toEqual({ status: "sent" });
  });

  it("never return a texted code without ZINNY_DEMO=1", async () => {
    vi.stubEnv("ZINNY_DEMO", "");
    const { uni, phone } = await phoneMember();
    const t0 = new Date();
    const d = inlineDefer();
    const s = await startPhoneSignIn({ universityId: uni.id, phone, ip: ip(), now: t0, defer: d.defer });
    expect(s.demoCode).toBeUndefined();
    await d.flush();
    const r = await resendPhoneCode({ ref: s.ref, ip: ip(), now: later(t0, 31_000), defer: () => {} });
    expect(r.demoCode).toBeUndefined();
  });

  it("return the texted code with ZINNY_DEMO=1, and it signs in", async () => {
    vi.stubEnv("ZINNY_DEMO", "1");
    const { uni, phone } = await phoneMember();
    const d = inlineDefer();
    const s = await startPhoneSignIn({ universityId: uni.id, phone, ip: ip(), defer: d.defer });
    await d.flush();
    expect(s.demoCode).toBe(codeIn(phone));
    const v = await verifyPhoneCode({ ref: s.ref, code: s.demoCode! });
    expect(v.status).toBe("signed_in");
  });

  it("give no code for a number with no account, even in demo mode", async () => {
    vi.stubEnv("ZINNY_DEMO", "1");
    const { uni } = await phoneMember();
    const s = await startPhoneSignIn({ universityId: uni.id, phone: freshPhone(), ip: ip(), defer: () => {} });
    expect(s.demoCode).toBeUndefined();
  });
});
