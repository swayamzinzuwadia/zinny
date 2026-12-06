/**
 * Demo data that mirrors the PRD examples: the three Data Analytics batches on
 * page 5 (12 seats left, 5 seats left, Full) and Riya's week on page 6.
 * Everything is created through the real services, as the real roles.
 *
 *   npm run db:seed        (password for every demo account: zinny123)
 *
 * Order (contracts.md section 6): the core seed below, then every module's
 * `seed(ctx)` in alphabetical order of module id (gamification last, because its demo only
 * fills in event types the other seeds didn't produce), then the white-label institute, then
 * every module's `lateSeed(ctx)` in the same order, for demo data at institutes other modules'
 * seeds make. Pending events are delivered after each module's step.
 */
import "./load-env";
import bcrypt from "bcryptjs";
import { and, eq, inArray, isNull, like, or } from "drizzle-orm";
import type { SeedContext, SeedIds } from "../contracts/module";
import { closeDb, systemDb } from "./client";
import { batches, courses, departments, enrolments, roleAssignments, studentDepartments, students as studentRecords, universities, users } from "./schema";
import { drainEvents } from "../server/events-drain";
import { lateSeeds, seeds } from "../server/registry";
import { loadActor, systemActorFor } from "../server/actor";
import type { Actor } from "../server/authz/engine";
import { addDays, todayIn, weekStart } from "../server/lib/dates";
import { createSection, getBatchPlan, setIncharge, type PlanDayInput } from "../server/services/batch-plan";
import { createBatch, facultyExpiryAlerts } from "../server/services/batches";
import { createCourse, updateCourse } from "../server/services/courses";
import { createDepartment, listDepartments } from "../server/services/departments";
import { holdSeat, requestSwitch } from "../server/services/enrolment";
import { recordExternalOrder } from "../server/services/external-orders";
import { createUniversity } from "../server/services/support";
import { ensureFallbackAddressTx, setUniversityModeTx } from "../server/services/site-addresses";
import { fallbackHostFor } from "../server/site/hosts";
import { importPeople, linkParent, listPeople } from "../server/services/users";
import { sendAnnouncement } from "../server/services/daily";

const PASSWORD = "zinny123";
const SLUG = "demo";
/** The white-label test institute: its own address is <slug>.localhost in development. */
export const WHITE_LABEL_SLUG = "sunrise";

async function upsertStaff(email: string, name: string, role: "super_admin" | "support_agent") {
  const db = systemDb();
  const [existing] = await db.select().from(users).where(eq(users.email, email));
  const u = existing ?? (await db.insert(users).values({ email, name }).returning())[0];
  const [has] = await db.select().from(roleAssignments).where(eq(roleAssignments.userId, u.id));
  if (!has) await db.insert(roleAssignments).values({ userId: u.id, role, scopeType: "platform" });
  return u;
}

/** Seeds the Demo University (replacing it), then runs every module seed. Returns the context modules got. */
export async function seedDemo(): Promise<SeedContext> {
  const refusal = seedRefusal();
  if (refusal) throw new Error(refusal);
  const db = systemDb();
  const today = todayIn("Asia/Kolkata");
  const nextMonday = addDays(weekStart(today), 7);
  const nextSaturday = addDays(nextMonday, 5);
  const runningSince = addDays(weekStart(today), -21);
  const termEnd = addDays(nextMonday, 90);

  console.log("Resetting demo institute…");
  await db.delete(universities).where(eq(universities.slug, SLUG));

  const zara = await upsertStaff("zara@zinny.demo", "Zara Zinny", "super_admin");
  await upsertStaff("sid@zinny.demo", "Sid Support", "support_agent");

  const zaraActor = await loadActor(zara.id, null);
  const uni = await createUniversity(zaraActor, {
    name: "Demo Institute",
    slug: SLUG,
    adminName: "Asha Admin",
    adminEmail: "asha@demo.edu",
    invoicePrefix: "DEMO",
  });
  await db
    .update(universities)
    .set({ gstin: "27AABCD1234E1Z5", legalName: "Demo Institute Trust", address: "Mumbai, Maharashtra" })
    .where(eq(universities.id, uni.id));

  const [asha] = await db.select().from(users).where(eq(users.email, "asha@demo.edu"));
  const admin = await loadActor(asha.id, uni.id);

  console.log("Departments and people…");
  await createDepartment(admin, { code: "CS", name: "Computer Science" });
  await createDepartment(admin, { code: "MKT", name: "Marketing" });

  const vikramEnds = addDays(today, 10);
  const students = [
    "Riya Sharma", "Kabir Mehta", "Aditi Rao", "Ishaan Gupta", "Meera Nair", "Rohan Das",
    "Sneha Patil", "Arjun Singh", "Zoya Khan", "Tara Iyer", "Neil Joshi", "Diya Kapoor",
  ];
  const csv = [
    "name,email,phone,role,department,access_ends",
    "Bharat Board,bharat@demo.edu,,board_owner,,",
    "Arun Accounts,arun@demo.edu,,accounts_fees,,",
    "Hema Head,hema@demo.edu,,hod,CS,",
    "Mehul Head,mehul@demo.edu,,hod,MKT,",
    "Farah Faculty,farah@demo.edu,,permanent_faculty,CS,",
    "Vikram Visiting,vikram@demo.edu,,visiting_faculty,CS," + vikramEnds,
    "Neel Faculty,neel@demo.edu,,permanent_faculty,MKT,",
    ...students.map((s) => `${s},${s.split(" ")[0].toLowerCase()}@demo.edu,,student,,`),
  ].join("\n");
  const imported = await importPeople(admin, csv, { commit: true });
  if (imported.errors) throw new Error(JSON.stringify(imported.rows.filter((r) => !r.ok)));
  // Students see only their departments' courses: the demo students belong to every department.
  {
    const studentRows = await db
      .select({ userId: roleAssignments.userId })
      .from(roleAssignments)
      .where(and(eq(roleAssignments.universityId, uni.id), eq(roleAssignments.role, "student")));
    const deptRows = await db.select({ id: departments.id }).from(departments).where(eq(departments.universityId, uni.id));
    if (studentRows.length && deptRows.length)
      await db
        .insert(studentDepartments)
        .values(studentRows.flatMap((s) => deptRows.map((d) => ({ universityId: uni.id, userId: s.userId, departmentId: d.id }))))
        .onConflictDoNothing();
  }

  const byEmail = async (email: string) => {
    const [u] = await db.select().from(users).where(eq(users.email, email));
    return u;
  };

  // Student records: the import above gave everyone a student ID. A real institute's students
  // come in several ways, so the demo shows each: from its website (with the website's own ID
  // and what the sign-up form asked), added by staff, and with the joining code.
  {
    const fromWebsite: Record<string, { ref: string; guardian: string; guardianPhone: string; school: string; city: string; extra: Record<string, unknown> }> = {
      "riya@demo.edu": { ref: "wp-1041", guardian: "Sunita Sharma", guardianPhone: "98200 11041", school: "St. Xavier's High School", city: "Mumbai", extra: { board: "CBSE", heard_from: "Instagram" } },
      "kabir@demo.edu": { ref: "wp-1042", guardian: "Rajesh Mehta", guardianPhone: "98200 11042", school: "Podar International School", city: "Thane", extra: { board: "ICSE", heard_from: "A friend" } },
      "aditi@demo.edu": { ref: "wp-1047", guardian: "Lakshmi Rao", guardianPhone: "98200 11047", school: "Kendriya Vidyalaya", city: "Pune", extra: { board: "CBSE" } },
      "ishaan@demo.edu": { ref: "wp-1053", guardian: "Anil Gupta", guardianPhone: "98200 11053", school: "Delhi Public School", city: "Navi Mumbai", extra: { board: "CBSE", heard_from: "Google" } },
    };
    const other: Record<string, "staff" | "joining_code"> = {
      "meera@demo.edu": "staff", "rohan@demo.edu": "staff", "sneha@demo.edu": "staff",
      "arjun@demo.edu": "joining_code", "zoya@demo.edu": "joining_code",
    };
    for (const [email, w] of Object.entries(fromWebsite)) {
      await db
        .update(studentRecords)
        .set({ source: "website", sourceRef: w.ref, guardianName: w.guardian, guardianPhone: w.guardianPhone, school: w.school, city: w.city, extra: w.extra })
        .where(and(eq(studentRecords.universityId, uni.id), eq(studentRecords.userId, (await byEmail(email)).id)));
    }
    for (const [email, source] of Object.entries(other)) {
      await db.update(studentRecords).set({ source }).where(and(eq(studentRecords.universityId, uni.id), eq(studentRecords.userId, (await byEmail(email)).id)));
    }
  }
  const actorFor = async (email: string): Promise<Actor> => loadActor((await byEmail(email)).id, uni.id);
  const hema = await actorFor("hema@demo.edu");
  const mehul = await actorFor("mehul@demo.edu");
  const farah = await byEmail("farah@demo.edu");
  const vikram = await byEmail("vikram@demo.edu");
  const neel = await byEmail("neel@demo.edu");
  const depts = await listDepartments(admin);
  const cs = depts.find((d) => d.code === "CS")!;
  const mkt = depts.find((d) => d.code === "MKT")!;

  console.log("Courses and batches (PRD page 5)…");
  const da = await createCourse(hema, {
    departmentId: cs.id,
    title: "Data Analytics",
    description: "Excel to SQL to dashboards: analyse real business data end to end.",
    pricePaise: 12_000_00,
  });
  const days = (d: number[], s: string, e: string) => d.map((weekday) => ({ weekday, startTime: s, endTime: e }));
  const daMorning = await createBatch(hema, {
    courseId: da.id, name: "Weekday morning", startDate: nextMonday, endDate: termEnd, seatLimit: 15,
    slots: days([1, 2, 3, 4, 5], "09:00", "11:00"), faculty: [{ userId: farah.id, role: "permanent_faculty" }],
    meetingUrl: "https://meet.google.com/demo-morning",
  });
  const daEvening = await createBatch(hema, {
    courseId: da.id, name: "Weekday evening", startDate: nextMonday, endDate: termEnd, seatLimit: 8,
    slots: days([1, 2, 3, 4, 5], "19:00", "21:00"), faculty: [{ userId: farah.id, role: "permanent_faculty" }],
  });
  const daWeekend = await createBatch(hema, {
    courseId: da.id, name: "Weekend", startDate: nextSaturday, endDate: termEnd, seatLimit: 3,
    slots: days([6, 7], "10:00", "13:00"), faculty: [{ userId: vikram.id, role: "visiting_faculty" }],
  });
  await updateCourse(hema, da.id, { status: "published" });

  const py = await createCourse(hema, {
    departmentId: cs.id,
    title: "Python Basics",
    description: "Programming from zero, with small projects every weekend.",
    pricePaise: 4_000_00,
  });
  const pyWeekend = await createBatch(hema, {
    courseId: py.id, name: "Weekend", startDate: runningSince, endDate: termEnd, seatLimit: 30,
    slots: days([6, 7], "10:00", "13:00"), faculty: [{ userId: farah.id, role: "permanent_faculty" }],
  });
  const pyEvening = await createBatch(hema, {
    courseId: py.id, name: "Weekday evening", startDate: runningSince, endDate: termEnd, seatLimit: 12,
    slots: days([1, 2, 3, 4], "17:00", "19:00"), faculty: [{ userId: farah.id, role: "permanent_faculty" }],
    meetingUrl: "https://meet.google.com/demo-python",
  });
  await updateCourse(hema, py.id, { status: "published" });

  // Running on weekdays, so the Today board always has classes on a weekday.
  const ml = await createCourse(hema, {
    departmentId: cs.id,
    title: "Machine Learning Foundations",
    description: "Regression, classification and model evaluation with Python.",
    pricePaise: 15_000_00,
  });
  const mlMorning = await createBatch(hema, {
    courseId: ml.id, name: "Morning", startDate: runningSince, endDate: termEnd, seatLimit: 10,
    slots: days([1, 2, 3, 4, 5], "10:00", "12:00"), faculty: [{ userId: farah.id, role: "permanent_faculty" }],
    meetingUrl: "https://meet.google.com/demo-ml",
  });
  await updateCourse(hema, ml.id, { status: "published" });

  const dm = await createCourse(mehul, {
    departmentId: mkt.id,
    title: "Digital Marketing",
    description: "Performance marketing, content and analytics for real brands.",
    pricePaise: 8_000_00,
  });
  const dmEvening = await createBatch(mehul, {
    courseId: dm.id, name: "Evening", startDate: runningSince, endDate: termEnd, seatLimit: 25,
    slots: days([2, 4], "19:00", "21:00"), faculty: [{ userId: neel.id, role: "permanent_faculty" }],
  });
  const dmSaturday = await createBatch(mehul, {
    courseId: dm.id, name: "Saturday intensive", startDate: nextSaturday, endDate: termEnd, seatLimit: 20,
    slots: days([6], "14:00", "18:00"), faculty: [{ userId: neel.id, role: "permanent_faculty" }],
  });
  await updateCourse(mehul, dm.id, { status: "published" });

  // Incharge, sections with their own faculty, and a day-number plan for every batch. Done before
  // anyone enrols, so no student gets a "plan updated" notification for the first draft.
  console.log("Batch incharges, subjects and plans…");
  type SeedSection = { title: string; faculty: string | null; share: number; topics?: string[]; about?: string };
  const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  const withTopics = (numbers: number[], topics: string[] = []): PlanDayInput[] => numbers.map((dayNumber, i) => ({ dayNumber, topic: topics[i] ?? null }));
  /** Splits the batch's class days between the sections by their share, in order, with nothing left over. */
  const planBatch = async (as: Actor, batchId: string, inchargeId: string, sections: SeedSection[]) => {
    await setIncharge(as, batchId, inchargeId);
    const total = (await getBatchPlan(as, batchId)).timetable.classDays;
    const whole = sections.reduce((n, x) => n + x.share, 0);
    let next = 1;
    for (const [i, sec] of sections.entries()) {
      const last = i === sections.length - 1 ? total : Math.min(total, next + Math.max(1, Math.round((total * sec.share) / whole)) - 1);
      await createSection(as, batchId, { title: sec.title, description: sec.about ?? "", facultyUserId: sec.faculty, days: withTopics(range(next, last), sec.topics) });
      next = last + 1;
    }
  };
  const daPlan = (lead: string, second: string): SeedSection[] => [
    { title: "Excel foundations", faculty: lead, share: 20, topics: ["Cleaning messy data", "Lookups and references", "Pivot tables", "Charts that answer a question"], about: "Spreadsheets as an analysis tool." },
    { title: "SQL for analysis", faculty: second, share: 30, topics: ["Select, filter, sort", "Joins", "Grouping and aggregates", "Window functions"] },
    { title: "Dashboards and storytelling", faculty: lead, share: 25, topics: ["Choosing the right chart", "Building a dashboard"] },
    { title: "Capstone project", faculty: second, share: 20, topics: ["Project briefing"] },
    { title: "Revision", faculty: lead, share: 5 },
  ];
  const hemaId = (await byEmail("hema@demo.edu")).id;
  const mehulId = (await byEmail("mehul@demo.edu")).id;
  await planBatch(hema, daMorning.id, hemaId, daPlan(farah.id, hemaId));
  await planBatch(hema, daEvening.id, farah.id, daPlan(farah.id, hemaId));
  // The weekend batch is Vikram's alone, and his access ends soon: its timetable says so.
  await planBatch(hema, daWeekend.id, hemaId, [
    { title: "Excel foundations", faculty: vikram.id, share: 30, topics: ["Cleaning messy data", "Pivot tables"] },
    { title: "SQL for analysis", faculty: vikram.id, share: 40, topics: ["Select, filter, sort", "Joins"] },
    { title: "Dashboards and capstone", faculty: vikram.id, share: 30 },
  ]);
  const pyPlan: SeedSection[] = [
    { title: "Python basics", faculty: farah.id, share: 30, topics: ["Variables and types", "Conditions and loops", "Functions", "Lists and dictionaries"] },
    { title: "Working with data", faculty: hemaId, share: 30, topics: ["Reading files", "Cleaning with pandas"] },
    { title: "Projects", faculty: farah.id, share: 30, topics: ["Project 1: expense tracker"] },
    { title: "Revision and viva", faculty: hemaId, share: 10 },
  ];
  await planBatch(hema, pyWeekend.id, farah.id, pyPlan);
  await planBatch(hema, pyEvening.id, farah.id, pyPlan);
  const dmPlan: SeedSection[] = [
    { title: "Marketing fundamentals", faculty: mehulId, share: 20, topics: ["Customers and positioning", "The marketing funnel"] },
    { title: "Search and social ads", faculty: neel.id, share: 35, topics: ["Keyword research", "Writing ad copy", "Budgets and bidding"] },
    { title: "Content and email", faculty: neel.id, share: 25, topics: ["Content calendar"] },
    { title: "Analytics and reporting", faculty: mehulId, share: 20 },
  ];
  await planBatch(mehul, dmEvening.id, mehulId, dmPlan);
  await planBatch(mehul, dmSaturday.id, neel.id, dmPlan);

  // Machine Learning is the batch that shows every warning: two class days with nothing planned,
  // a section without faculty, visiting faculty whose access ends first, and a plan that runs
  // two days past the end date. Day 12 is shared by two sections, each with its own hour.
  {
    await setIncharge(hema, mlMorning.id, farah.id);
    const total = (await getBatchPlan(hema, mlMorning.id)).timetable.classDays;
    const add = (title: string, facultyUserId: string | null, days: PlanDayInput[], description = "") => createSection(hema, mlMorning.id, { title, description, facultyUserId, days });
    await add(
      "Python for machine learning",
      farah.id,
      [...withTopics(range(1, 11), ["NumPy arrays", "Pandas data frames", "Plotting with matplotlib", "Train and test splits"]), { dayNumber: 12, topic: "Recap and quiz", startTime: "10:00", endTime: "11:00" }],
      "The Python every later subject relies on.",
    );
    await add("Regression", hemaId, [
      { dayNumber: 12, topic: "What a model is", startTime: "11:00", endTime: "12:00" },
      ...withTopics(range(13, 30), ["Simple linear regression", "Multiple regression", "Reading the coefficients", "Regularisation", "Regression case study"]),
    ]);
    await add("Classification", vikram.id, withTopics(range(31, 45), ["Logistic regression", "Decision trees", "Random forests"]));
    // Days 46 and 47 are left out on purpose.
    await add("Model evaluation", null, withTopics(range(48, 60), ["Accuracy, precision and recall", "Cross-validation"]));
    await add("Capstone and revision", farah.id, withTopics(range(61, total + 2), ["Capstone briefing"]));
  }

  // Institute courses are free for the institute's students: they're enrolled at once.
  console.log("Enrolments…");
  const enrol = async (first: string, batchId: string) => {
    const s = await actorFor(`${first.toLowerCase()}@demo.edu`);
    return holdSeat(s, { batchId });
  };
  // Riya's week is the PRD page 6 example.
  await enrol("Riya", daMorning.id);
  await enrol("Riya", dmEvening.id);
  await enrol("Riya", pyWeekend.id);
  const kabir = await enrol("Kabir", daMorning.id);
  await enrol("Aditi", daMorning.id); // morning: 3 of 15 → 12 seats left
  for (const s of ["Ishaan", "Meera", "Rohan"]) await enrol(s, daEvening.id); // evening: 3 of 8 → 5 left
  for (const s of ["Sneha", "Arjun", "Zoya"]) await enrol(s, daWeekend.id); // weekend: 3 of 3 → Full
  for (const s of ["Tara", "Neil", "Diya", "Ishaan"]) await enrol(s, pyWeekend.id);
  for (const s of ["Aditi", "Tara"]) await enrol(s, dmEvening.id);
  // Meera is in two batches that meet at the same time (Data Analytics and Digital Marketing,
  // both in the evening on Tuesday and Thursday). Nobody can get into that position any more;
  // she stands for a student who was in both before clashes became a firm rule, so her second
  // seat is written straight to the table. Both batch pages flag her for staff to sort out.
  {
    const meera = await byEmail("meera@demo.edu");
    await db.insert(enrolments).values({ universityId: uni.id, userId: meera.id, courseId: dm.id, batchId: dmEvening.id, status: "active", enrolledAt: new Date() });
  }
  for (const s of ["Ishaan", "Meera", "Rohan", "Sneha", "Arjun", "Zoya", "Tara", "Diya"]) await enrol(s, mlMorning.id); // 8 of 10: almost full
  for (const s of ["Kabir", "Aditi", "Rohan"]) await enrol(s, pyEvening.id);

  // A pending batch switch for Hema to approve.
  await requestSwitch(await actorFor("kabir@demo.edu"), {
    enrolmentId: kabir.enrolmentId,
    toBatchId: daEvening.id,
    reason: "Started an internship in the mornings",
  });

  // Orders paid on the institute's own website (v2 step 1). Both students have paid and have no
  // seat yet: Kabir's order came with no batch chosen, and the batch chosen for Aditi meets at
  // the same time as her Data Analytics class, so staff have to pick another.
  {
    const sys = systemActorFor(uni.id);
    const recordOf = async (email: string) =>
      (await db.select().from(studentRecords).where(and(eq(studentRecords.universityId, uni.id), eq(studentRecords.userId, (await byEmail(email)).id))))[0];
    const paidAt = new Date(Date.now() - 2 * 3_600_000);
    await recordExternalOrder(sys, { studentId: (await recordOf("kabir@demo.edu")).id, courseId: dm.id, basePaise: 8_000_00, gstPaise: 1_440_00, totalPaise: 9_440_00, externalRef: "WC-20418", paymentRef: "pay_site_20418", paidAt });
    await recordExternalOrder(sys, { studentId: (await recordOf("aditi@demo.edu")).id, courseId: ml.id, batchId: mlMorning.id, basePaise: 15_000_00, gstPaise: 2_700_00, totalPaise: 17_700_00, externalRef: "WC-20431", paymentRef: "pay_site_20431", paidAt });
  }

  const riya = (await listPeople(admin, "students")).find((p) => p.name === "Riya Sharma")!;
  await linkParent(admin, { studentUserId: riya.id, parentEmail: "pallavi@demo.edu", parentName: "Pallavi Sharma" });

  // Home › Announcements (admin redesign part 12a): what Hema and Farah sent their batches.
  await sendAnnouncement(hema, { batchIds: [daMorning.id, daEvening.id], title: "Mock test on Saturday", body: "One hour, in your usual class link. Bring a calculator." });
  await sendAnnouncement(await actorFor("farah@demo.edu"), { batchIds: [pyWeekend.id], title: "No class on Sunday", body: "We make it up next Saturday at the usual time." });

  // Vikram's access ends before the weekend batch does → Hema gets an alert.
  await facultyExpiryAlerts(systemActorFor(uni.id), 14);

  const hash = await bcrypt.hash(PASSWORD, 10);
  await db
    .update(users)
    .set({ passwordHash: hash })
    .where(or(like(users.email, "%@demo.edu"), like(users.email, "%@zinny.demo")));

  // Core's own events (invites, enrolments) have no handlers until modules register them.
  await drainEvents({ retryNow: true });

  const ctx: SeedContext = {
    universityId: uni.id,
    universitySlug: SLUG,
    today,
    actorFor,
    systemActor: systemActorFor(uni.id),
    ids: await seedIds(uni.id),
  };
  for (const { id, seed } of seeds()) {
    console.log(`Module seed: ${id}…`);
    await seed(ctx);
    await drainEvents({ retryNow: true });
  }

  // Zinny team members added by module seeds (zinny-team-panel) get the demo password too.
  // University people stay as the module seeds left them: identity keeps a few invitees without one.
  await db
    .update(users)
    .set({ passwordHash: hash })
    .where(and(like(users.email, "%@zinny.demo"), isNull(users.passwordHash)));

  await seedWhiteLabel(zaraActor);

  // Demo data at the institutes the module seeds made (the marketplace's other sellers): once they all exist.
  for (const { id, seed } of lateSeeds()) {
    console.log(`Module seed, after the others: ${id}…`);
    await seed(ctx);
    await drainEvents({ retryNow: true });
  }

  return ctx;
}

/**
 * A white-label institute beside the Demo Institute (replacing it), made the way the Zinny
 * team makes one: its mode and its fallback address in the transaction that creates it. It
 * answers at <slug>.localhost:PORT with short paths. Its people, brand and payments come with
 * the later parts of white label.
 */
async function seedWhiteLabel(zinnyTeam: Actor) {
  console.log("White-label institute…");
  const db = systemDb();
  await db.delete(universities).where(eq(universities.slug, WHITE_LABEL_SLUG));
  await db.transaction(async (tx) => {
    const [uni] = await tx
      .insert(universities)
      .values({
        name: "Sunrise Academy",
        slug: WHITE_LABEL_SLUG,
        invoicePrefix: "SUN",
        legalName: "Sunrise Learning Foundation",
        address: "Pune, Maharashtra",
        gstin: "27AAECS4821K1Z3",
      })
      .returning();
    await setUniversityModeTx(tx, zinnyTeam, uni.id, "white_label");
    await ensureFallbackAddressTx(tx, zinnyTeam, uni.id);
  });
}

/** The core seed's records by name, for module seeds (contracts.md section 6). */
async function seedIds(universityId: string): Promise<SeedIds> {
  const db = systemDb();
  const depts = await db.select().from(departments).where(eq(departments.universityId, universityId));
  const cs = await db.select().from(courses).where(eq(courses.universityId, universityId));
  const bs = await db.select().from(batches).where(eq(batches.universityId, universityId));
  const people = await db
    .selectDistinct({ id: users.id, email: users.email })
    .from(users)
    .innerJoin(roleAssignments, eq(roleAssignments.userId, users.id))
    .where(eq(roleAssignments.universityId, universityId));
  const staff = await db.select({ id: users.id, email: users.email }).from(users).where(like(users.email, "%@zinny.demo"));
  const active = await db
    .select({ id: enrolments.id, userId: enrolments.userId, courseId: enrolments.courseId })
    .from(enrolments)
    .where(and(eq(enrolments.universityId, universityId), inArray(enrolments.status, ["active", "completed"])));
  const titleOf = new Map(cs.map((c) => [c.id, c.title]));
  const emailOf = new Map([...people, ...staff].map((p) => [p.id, p.email]));
  return {
    departments: Object.fromEntries(depts.map((d) => [d.code, d.id])),
    courses: Object.fromEntries(cs.map((c) => [c.title, c.id])),
    batches: Object.fromEntries(bs.map((b) => [`${titleOf.get(b.courseId)} / ${b.name}`, b.id])),
    users: Object.fromEntries([...people, ...staff].map((p) => [p.email, p.id])),
    enrolments: Object.fromEntries(active.map((e) => [`${emailOf.get(e.userId)} / ${titleOf.get(e.courseId)}`, e.id])),
  };
}

/**
 * The demo data includes a Zinny Super Admin and dozens of accounts whose password is
 * "zinny123", so it must never reach a database with real people in it. It runs in
 * development and on demo deployments (ZINNY_DEMO=1) only.
 */
export function seedRefusal(env: NodeJS.ProcessEnv = process.env): string | null {
  const production = env.NODE_ENV === "production" || env.VERCEL_ENV === "production";
  if (production && env.ZINNY_DEMO !== "1") {
    return "Refusing to seed: this looks like production (NODE_ENV or VERCEL_ENV is production) and ZINNY_DEMO isn't 1. The demo data adds a Super Admin and accounts with the password zinny123.";
  }
  return null;
}

if (process.argv[1]?.endsWith("seed.ts")) {
  const refusal = seedRefusal();
  if (refusal) {
    console.error(refusal);
    process.exit(1);
  }
  seedDemo()
    .then(() => {
      const port = process.env.PORT ?? "3000";
      console.log(`\nDone. Open http://localhost:${port}/login — every demo account uses the password "${PASSWORD}".`);
      console.log(`The white-label institute answers at http://${fallbackHostFor(WHITE_LABEL_SLUG)}:${port}/ (its own address).`);
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(closeDb);
}
