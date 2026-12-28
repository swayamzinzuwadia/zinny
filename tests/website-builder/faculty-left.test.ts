/**
 * A teacher who has left (no active staff role any more) comes off the public Faculty section
 * and their profile page, unless the institute chooses to keep showing them.
 */
import { afterAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { roleAssignments } from "@/db/schema";
import { publishPage } from "@/modules/website-builder/builder";
import { approveFacultyProfile, listFacultyProfiles, saveFacultyProfile, setFacultyProfileKept } from "@/modules/website-builder/faculty";
import { publicFacultyProfile, publicHome, sitemapEntries } from "@/modules/website-builder/public";
import { assignRole, revokeRole } from "@/server/services/users";
import { siteFixture } from "./helpers";

afterAll(closeDb);

const BIO = "Fifteen years teaching data analytics to working professionals across India.";

async function withLiveProfile(name: string) {
  const f = await siteFixture(name);
  await publishPage(f.admin);
  const saved = await saveFacultyProfile(f.otherFaculty, f.otherFacultyUserId, { headline: "Senior Lecturer", bio: BIO, subjects: "SQL" }, { submit: true });
  await approveFacultyProfile(f.admin, saved.id);
  const leave = async () => {
    const rows = await systemDb()
      .select()
      .from(roleAssignments)
      .where(and(eq(roleAssignments.universityId, f.uni.id), eq(roleAssignments.userId, f.otherFacultyUserId)));
    for (const r of rows.filter((x) => !x.revokedAt)) await revokeRole(f.admin, r.id);
  };
  const shown = async () => ({
    home: ((await publicHome(f.uni.id, f.uni.slug))?.faculty ?? []).map((c) => c.name),
    page: (await publicFacultyProfile(f.uni.id, f.uni.slug, saved.id))?.name ?? null,
  });
  return { ...f, profileId: saved.id, leave, shown };
}

describe("website: a teacher who has left", () => {
  it("comes off the Faculty section and their profile page once they hold no staff role", async () => {
    const f = await withLiveProfile("Left Faculty U");
    expect(await f.shown()).toEqual({ home: ["Faculty Omar"], page: "Faculty Omar" });
    await f.leave();
    expect(await f.shown()).toEqual({ home: [], page: null });
    expect((await sitemapEntries(f.uni.id, f.uni.slug)).some((p) => p.path.endsWith(`/faculty/${f.profileId}`))).toBe(false);
  });

  it("stays when the institute keeps showing them, and comes off again when it stops", async () => {
    const f = await withLiveProfile("Kept Faculty U");
    await f.leave();
    await setFacultyProfileKept(f.admin, f.profileId, true);
    expect(await f.shown()).toEqual({ home: ["Faculty Omar"], page: "Faculty Omar" });
    await setFacultyProfileKept(f.admin, f.profileId, false);
    expect(await f.shown()).toEqual({ home: [], page: null });
  });

  it("comes back by itself when they rejoin the staff", async () => {
    const f = await withLiveProfile("Rejoined Faculty U");
    await f.leave();
    expect((await f.shown()).home).toEqual([]);
    await assignRole(f.admin, { userId: f.otherFacultyUserId, role: "permanent_faculty", departmentId: f.dept.id });
    expect(await f.shown()).toEqual({ home: ["Faculty Omar"], page: "Faculty Omar" });
  });

  it("being only a student here doesn't count as being on staff", async () => {
    const f = await withLiveProfile("Student Now U");
    await f.leave();
    await assignRole(f.admin, { userId: f.otherFacultyUserId, role: "student" });
    expect(await f.shown()).toEqual({ home: [], page: null });
  });

  it("the admin's list says who is no longer on staff and whether they are kept", async () => {
    const f = await withLiveProfile("Listed Faculty U");
    const row = async () => (await listFacultyProfiles(f.admin, "all")).rows.find((r) => r.id === f.profileId)!;
    expect(await row()).toMatchObject({ onStaff: true, keepAfterLeaving: false });
    await f.leave();
    expect(await row()).toMatchObject({ onStaff: false, keepAfterLeaving: false });
    await setFacultyProfileKept(f.admin, f.profileId, true);
    expect(await row()).toMatchObject({ onStaff: false, keepAfterLeaving: true });
  });

  it("only someone who manages the website can keep a profile showing", async () => {
    const f = await withLiveProfile("Keep Permission U");
    await expect(setFacultyProfileKept(f.faculty, f.profileId, true)).rejects.toThrow(/access/i);
    await expect(setFacultyProfileKept(f.studentActor, f.profileId, true)).rejects.toThrow(/access/i);
    await expect(setFacultyProfileKept(f.admin, f.profileId, true)).resolves.toMatchObject({ keepAfterLeaving: true });
  });
});
