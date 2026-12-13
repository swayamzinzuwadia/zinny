/**
 * The admin panel's search (admin redesign 4.2, part 5): records by name, mobile and student
 * ID, only within the person's reach; modules add theirs through `adminSearch`; the palette's
 * page and Create commands are the menus' own.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { studentDepartments, type students } from "@/db/schema";
import { ensureStudentRecordTx, systemActorFor, withTenant, type Actor } from "@/server/core";
import { setTestModules } from "@/server/registry";
import { adminSearch } from "@/server/services/search";
import { makeDepartment, person, setupCourse } from "../fixtures";

afterAll(async () => {
  setTestModules([]);
  await closeDb();
});

type Shop = Awaited<ReturnType<typeof setupCourse>>;
let s: Shop;
let other: { id: string };
let otherHod: Actor;
let riya: typeof students.$inferSelect;
let kabir: typeof students.$inferSelect;

async function student(name: string, phone: string) {
  const p = await person(name, "student", { universityId: s.uni.id });
  const sys = systemActorFor(s.uni.id);
  const { student: record } = await withTenant(sys, (tx) => ensureStudentRecordTx(tx, sys, p.user.id, { source: "staff", details: { contactPhone: phone } }));
  return record;
}

beforeAll(async () => {
  s = await setupCourse({ name: "Search Institute" });
  other = await makeDepartment(s.uni.id, "MKT", "Marketing");
  otherHod = await (await person("Hod Mira", "hod", { universityId: s.uni.id, departmentId: other.id })).actor();
  riya = await student("Riya Search", "+91 98200 41127");
  kabir = await student("Kabir Search", "+91 99000 12345");
  // Riya belongs to Computer Science only, Kabir to Marketing only.
  await systemDb().delete(studentDepartments).where(and(eq(studentDepartments.userId, riya.userId), eq(studentDepartments.departmentId, other.id)));
  await systemDb().delete(studentDepartments).where(and(eq(studentDepartments.userId, kabir.userId), eq(studentDepartments.departmentId, s.dept.id)));
});

const hits = async (a: Actor, q: string, group = "students") => ((await adminSearch(a, q)).find((g) => g.id === group)?.hits ?? []).map((h) => h.title);

describe("finding a student", () => {
  it("by student ID, in any letter case", async () => {
    expect(await hits(s.admin, riya.studentNo)).toEqual(["Riya Search"]);
    expect(await hits(s.admin, riya.studentNo.toLowerCase())).toEqual(["Riya Search"]);
  });

  it("by mobile, however it is typed", async () => {
    expect(await hits(s.admin, "9820041127")).toEqual(["Riya Search"]);
    expect(await hits(s.admin, "98200 41127")).toEqual(["Riya Search"]);
    expect(await hits(s.admin, "+91 99000")).toEqual(["Kabir Search"]);
  });

  it("by name, linking to the student's page", async () => {
    const [g] = (await adminSearch(s.admin, "riya search")).filter((x) => x.id === "students");
    expect(g.hits[0].path).toBe(`/admin/users/students/${riya.id}`);
  });

  it("a HOD finds their own department's students and never another department's", async () => {
    expect(await hits(s.hod, "Search")).toEqual(["Riya Search"]);
    expect(await hits(s.hod, kabir.studentNo)).toEqual([]);
    expect(await hits(s.hod, "99000 12345")).toEqual([]);
    expect(await hits(otherHod, "Search")).toEqual(["Kabir Search"]);
    expect(await hits(otherHod, riya.studentNo)).toEqual([]);
  });

  it("faculty find students on their batch pages, not here; a student finds nothing", async () => {
    const faculty = await (await person("Fac Search", "permanent_faculty", { universityId: s.uni.id, batchId: s.batch.id })).actor();
    expect(await hits(faculty, "Riya")).toEqual([]);
    const learner = await (await person("Lea Search", "student", { universityId: s.uni.id })).actor();
    expect(await adminSearch(learner, "Riya")).toEqual([]);
  });
});

describe("other records", () => {
  it("finds courses and batches in reach", async () => {
    expect(await hits(s.admin, "Data Anal", "courses")).toEqual(["Data Analytics"]);
    expect(await hits(s.admin, "Weekday", "batches")).toEqual(["Weekday morning"]);
    expect(await hits(otherHod, "Data Anal", "courses")).toEqual([]);
  });

  it("adds modules' results through adminSearch, and one module failing breaks nothing", async () => {
    setTestModules([
      { id: "marketplace", adminSearch: async () => [{ group: "Listings", id: "l1", title: "Data Analytics, recorded", path: "/admin/marketplace/l1" }] },
      {
        id: "assessments",
        adminSearch: async () => {
          throw new Error("down");
        },
      },
    ]);
    const groups = await adminSearch(s.admin, "Data");
    expect(groups.find((g) => g.label === "Listings")?.hits.map((h) => h.path)).toEqual(["/admin/marketplace/l1"]);
    expect(groups.find((g) => g.id === "courses")).toBeTruthy();
    setTestModules([]);
  });

  it("needs two letters", async () => {
    expect(await adminSearch(s.admin, "R")).toEqual([]);
  });
});
