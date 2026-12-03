/**
 * The students list as a file (v2 first release, step 3, part 1): what goes in each cell, and
 * that nothing a student or a website typed can run as a formula in a spreadsheet.
 */
import { describe, expect, it } from "vitest";
import type { StudentRow } from "@/server/core";
import { csvCell, csvPhone, studentsCsv } from "@/app/[uni]/admin/users/students/csv";

const row = (over: Partial<StudentRow["record"]>, seats: StudentRow["seats"] = [], waiting = false): StudentRow => ({
  record: {
    id: "s1",
    universityId: "u1",
    userId: "p1",
    studentNo: "SCC/26/0042",
    displayName: "Riya Shah",
    contactEmail: "riya@example.com",
    contactPhone: "+919820041127",
    source: "website",
    sourceRef: "1041",
    status: "active",
    guardianName: "Meena Shah",
    guardianPhone: "+919820041100",
    school: "St Xavier's",
    city: "Ahmedabad",
    extra: {},
    websiteSignIn: true,
    welcomedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...over,
  } as StudentRow["record"],
  seats,
  waiting,
});

describe("the students file", () => {
  it("has a heading row and one row per student, with the batch and whether they wait for a seat", () => {
    const seat = { enrolmentId: "e1", batchId: "b1", batchName: "Morning", courseTitle: "JEE Main 2027" };
    const csv = studentsCsv([row({}, [seat]), row({ displayName: "Tara Iyer", status: "left", source: "import" }, [seat], true)]);
    const lines = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n");
    expect(lines[0]).toBe("Student ID,Name,Mobile,Email,Batch,Came from,Status,Guardian,Guardian mobile,School,City");
    expect(lines[1]).toBe('SCC/26/0042,Riya Shah,98200 41127,riya@example.com,"JEE Main 2027, Morning",Website,Active,Meena Shah,98200 41100,St Xavier\'s,Ahmedabad');
    // A seat and a second payment still waiting are both said.
    expect(lines[2]).toContain('"JEE Main 2027, Morning; Waiting for a seat",Added by staff,Has left');
    expect(csv.startsWith("\uFEFF")).toBe(true);
  });

  it("makes plain text of anything a spreadsheet would run", () => {
    for (const bad of ["=1+1", "+cmd", "-2+3", "@SUM(A1)", "\tx", "  =HYPERLINK(1)", "\uFF1D1+1"]) expect(csvCell(bad).replace(/^"/, "").startsWith("'"), bad).toBe(true);
    expect(csvCell("Riya")).toBe("Riya");
    expect(csvCell('He said "hi", twice')).toBe('"He said ""hi"", twice"');
    expect(csvCell(null)).toBe("");
    const csv = studentsCsv([row({ displayName: "=HYPERLINK(\"http://evil.test\")", city: "@home" })]);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil.test"")"`);
    expect(csv).toContain(",'@home");
  });

  it("writes a mobile so it is not read as a sum", () => {
    expect(csvPhone("+919820041127")).toBe("98200 41127");
    expect(csvPhone("+14155550100")).toBe("0014155550100");
    expect(csvPhone(null)).toBe("");
    expect(csvCell(csvPhone("+919820041127"))).toBe("98200 41127");
  });

  it("says so when the list was longer than the file", () => {
    expect(studentsCsv([row({})], 1)).toContain("Only the first 1 students are in this file.");
    expect(studentsCsv([row({})])).not.toContain("Only the first");
  });
});
