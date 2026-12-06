/**
 * Demo data: a course on a deal with a code, a lecture, a combo, live batches (starting soon,
 * running, nearly full and full), and a marketplace learner who bought the lecture and a seat.
 * Selling needs Zinny's approval (admin redesign, part 1): the Demo Institute applies and Zinny's
 * Super Admin approves it before anything is listed.
 *
 * Then, in the late seed, once every module's seed has run (other modules make these institutes):
 * Zinny turns on selling for Riverside College of Commerce (the Zinny team panel's), which gets
 * two live batches of its own, so the directory has more than one seller; and Sunrise Academy
 * (the onboarding seed's sign-up) applies, so Zinny has an application to review. Both are there
 * after the first seed run.
 */
import { and, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import type { SeedContext } from "@/contracts/module";
import { systemDb } from "@/db/client";
import { courses, departments, orders, roleAssignments, students, universities, users } from "@/db/schema";
import { hashPassword } from "@/server/auth/passwords";
import { confirmPayment, loadActor, marketplaceAccessOf, type Actor } from "@/server/core";
import { addDays } from "@/server/lib/dates";
import { createBatch } from "@/server/services/batches";
import { createCourse, updateCourse } from "@/server/services/courses";
import { createDepartment } from "@/server/services/departments";
import { addPerson } from "@/server/services/users";
import { comboSources, createBatchListing, createCode, createCombo, createListing, listableSources } from "./listings";
import { mktLearners, mktListings } from "./schema";
import { applyToSell, decideSeller, type ApplicationInput } from "./seller";
import { startPurchase } from "./service";

/** The Demo Institute's application to sell. */
const DEMO_APPLICATION: ApplicationInput = {
  storefrontName: "Demo Institute",
  about:
    "Demo Institute teaches data analytics, programming and digital marketing to working people and final-year students in Mumbai. Batches are small and taught live by practitioners, and every course ends with a project learners can show an employer.",
  sells: "both",
  subjects: "Data analytics, Python, Machine learning, Digital marketing",
  contactName: "Asha Admin",
  contactPhone: "98200 12345",
  contactEmail: "asha@demo.edu",
  agreed: true,
};

/** Sunrise Academy's application, waiting for Zinny. */
const SUNRISE_APPLICATION: ApplicationInput = {
  storefrontName: "Sunrise Academy, Pune",
  about:
    "Sunrise Academy coaches school students in Pune for board exams and engineering entrance tests. We want to sell our recorded revision courses in physics, chemistry and maths to learners outside Pune, and seats in our weekend crash courses.",
  sells: "both",
  subjects: "Physics, Chemistry, Mathematics, JEE preparation",
  contactName: "Anita Kulkarni",
  contactPhone: "98200 11001",
  contactEmail: "anita@sunrise-academy.in",
  agreed: true,
};

/** Zinny's Super Admin, who decides on sellers in the demo. */
async function zinnySuperAdmin(): Promise<Actor | null> {
  const [zara] = await systemDb().select({ id: users.id }).from(users).where(eq(users.email, "zara@zinny.demo"));
  return zara ? loadActor(zara.id, null) : null;
}

/** The Demo Institute applies to sell and Zinny approves it, so its history reads like a real seller's. */
async function approveDemoSeller(ctx: SeedContext, zinny: Actor) {
  if ((await marketplaceAccessOf(ctx.universityId)).state === "off") await applyToSell(await ctx.actorFor("asha@demo.edu"), DEMO_APPLICATION);
  if ((await marketplaceAccessOf(ctx.universityId)).state === "applied") {
    await decideSeller(zinny, ctx.universityId, { to: "approved", review: "first", liveAllowed: true, note: "Welcome to the marketplace. Your courses are ready to list." });
  }
}

/** Sunrise Academy (the onboarding seed's sign-up), once it exists, applies to sell: Zinny's Sellers queue has one to review. */
async function seedApplicant() {
  const db = systemDb();
  const [sunrise] = await db.select().from(universities).where(and(eq(universities.slug, "sunrise-academy"), eq(universities.status, "active")));
  if (!sunrise || (await marketplaceAccessOf(sunrise.id)).state !== "off") return;
  const [admin] = await db
    .select({ userId: roleAssignments.userId })
    .from(roleAssignments)
    .where(and(eq(roleAssignments.universityId, sunrise.id), eq(roleAssignments.role, "institute_admin")))
    .limit(1);
  if (!admin) return;
  await applyToSell(await loadActor(admin.userId, sunrise.id), SUNRISE_APPLICATION);
}

export async function seed(ctx: SeedContext) {
  const zinny = await zinnySuperAdmin();
  if (zinny) await approveDemoSeller(ctx, zinny);
  const hema = await ctx.actorFor("hema@demo.edu");
  const sources = await listableSources(hema);
  const whole = sources.find((s) => s.canSellWhole);
  const lecture = sources.flatMap((s) => s.lectures).at(-1);

  const email = "neha@zinny.demo";
  const db = systemDb();
  const [created] = await db
    .insert(users)
    .values({ email, name: "Neha Kulkarni", passwordHash: await hashPassword("zinny123") })
    .onConflictDoNothing()
    .returning({ id: users.id });
  const [neha] = created ? [created] : await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  await db.insert(mktLearners).values({ userId: neha.id }).onConflictDoNothing();

  if (whole && lecture) {
    const course = await createListing(hema, {
      kind: "course",
      sourceId: whole.id,
      title: `${whole.title}: the full recordings`,
      description: "Every recorded lesson of this course, yours to watch at your own pace. The recordings come from our live batches, so you hear real questions from real students.",
      pricePaise: 349_900,
      compareAtPaise: 499_900,
    });
    await createCode(hema, { code: "WELCOME10", kind: "percent", value: 10, listingId: course.id });
    const forCombo = (await comboSources(hema)).slice(0, 2);
    if (forCombo.length === 2) {
      await createCombo(hema, {
        courseIds: forCombo.map((c) => c.id),
        title: `${forCombo[0].title} + ${forCombo[1].title}`,
        description: "Both courses' recordings together, for less than buying them one by one.",
        pricePaise: 449_900,
        compareAtPaise: 699_900,
      });
    }
    const single = await createListing(hema, {
      kind: "lecture",
      sourceId: lecture.id,
      title: lecture.title,
      description: "One lecture from our recorded catalogue, for when you want this topic and nothing else.",
      pricePaise: 29_900,
    });
    await seedMoreRecordings([hema, await ctx.actorFor("mehul@demo.edu")]);
    // The first paid order of the demo: the payments seed refunds part of it.
    const { orderId } = await startPurchase(neha.id, single.id);
    await confirmPayment(ctx.universityId, { orderId, gatewayPaymentId: `mock_pay_seed_${orderId.slice(0, 8)}` });
  }

  await seedLiveBatches(ctx, neha.id);
  await seedSalesHistory(ctx);
}

/**
 * Three months of marketplace sales (admin redesign, part 7), so Analytics, the Overview and
 * Zinny's Marketplace overview have something to show: six learners who signed up on their
 * own buy recordings on different days, two with the WELCOME10 code, and two checkouts are
 * left unpaid (one abandoned, one still in its first hour). Once: it stops if the learners exist.
 */
const SALES_BUYERS = [
  { email: "kabir@learner.demo", name: "Kabir Shah", daysAgo: [3, 41], code: true },
  { email: "meera@learner.demo", name: "Meera Iyer", daysAgo: [9], code: false },
  { email: "arjun@learner.demo", name: "Arjun Reddy", daysAgo: [17, 62], code: false },
  { email: "sana@learner.demo", name: "Sana Qureshi", daysAgo: [26], code: true },
  { email: "dev@learner.demo", name: "Dev Malhotra", daysAgo: [48, 75], code: false },
  { email: "ritu@learner.demo", name: "Ritu Bansal", daysAgo: [1], code: false },
];

async function seedSalesHistory(ctx: SeedContext) {
  const db = systemDb();
  // Once per institute: the learners are shared accounts, so a second demo institute (a test's,
  // after another seed made them) still gets its own history.
  const [done] = await db
    .select({ id: orders.id })
    .from(orders)
    .innerJoin(users, eq(users.id, orders.userId))
    .where(and(eq(users.email, SALES_BUYERS[0].email), eq(orders.universityId, ctx.universityId)))
    .limit(1);
  if (done) return;
  const recorded = await db
    .select({ id: mktListings.id, title: mktListings.title })
    .from(mktListings)
    .where(and(eq(mktListings.universityId, ctx.universityId), ne(mktListings.kind, "batch"), eq(mktListings.status, "live")));
  if (recorded.length === 0) return;
  const now = Date.now();
  const at = (daysAgo: number, hour = 11) => new Date(now - daysAgo * 86_400_000 - (hour % 5) * 3_600_000);
  let n = 0;
  // One hash for all six: bcrypt is slow on purpose.
  const passwordHash = await hashPassword("zinny123");
  for (const b of SALES_BUYERS) {
    const [made] = await db.insert(users).values({ email: b.email, name: b.name, passwordHash }).onConflictDoNothing().returning({ id: users.id });
    const [u] = made ? [made] : await db.select({ id: users.id }).from(users).where(eq(users.email, b.email));
    if (!u) continue;
    await db.insert(mktLearners).values({ userId: u.id }).onConflictDoNothing();
    for (const daysAgo of b.daysAgo) {
      const listing = recorded[n++ % recorded.length];
      const { orderId } = await startPurchase(u.id, listing.id, b.code ? "WELCOME10" : undefined, { skipCodeThatDoesNotFit: true }).catch(() => ({ orderId: null as string | null }));
      if (!orderId) continue;
      await confirmPayment(ctx.universityId, { orderId, gatewayPaymentId: `mock_pay_seed_${orderId.slice(0, 8)}` });
      const when = at(daysAgo, n);
      await db.update(orders).set({ createdAt: new Date(when.getTime() - 4 * 60_000), paidAt: when }).where(eq(orders.id, orderId));
    }
    // They signed up just before their first purchase, and became the institute's students with
    // it, so "New to you" in Analytics and Buyers' first purchase tell the same story.
    const [first] = await db
      .select({ at: sql<Date | null>`min(${orders.paidAt})` })
      .from(orders)
      .where(and(eq(orders.userId, u.id), eq(orders.universityId, ctx.universityId), eq(orders.channel, "marketplace"), isNotNull(orders.paidAt)));
    if (first?.at) {
      const firstPaid = new Date(first.at);
      const signedUp = new Date(firstPaid.getTime() - 10 * 60_000);
      await db.update(students).set({ createdAt: firstPaid }).where(and(eq(students.userId, u.id), eq(students.universityId, ctx.universityId)));
      await db.update(mktLearners).set({ createdAt: signedUp }).where(eq(mktLearners.userId, u.id));
    }
  }
  // A checkout left unpaid a day ago (abandoned), and one started minutes ago (still in its first hour).
  const [ritu, meera] = await db.select({ id: users.id }).from(users).where(inArray(users.email, [SALES_BUYERS[5].email, SALES_BUYERS[1].email]));
  for (const [who, minutesAgo] of [
    [ritu, 26 * 60],
    [meera, 12],
  ] as const) {
    if (!who) continue;
    const listing = recorded[(n++ + 1) % recorded.length];
    const started = await startPurchase(who.id, listing.id).catch(() => null);
    if (started) await db.update(orders).set({ createdAt: new Date(now - minutesAgo * 60_000) }).where(eq(orders.id, started.orderId));
  }
}

/**
 * After every module's seed (contracts.md section 6): the Zinny team panel makes Riverside and
 * the onboarding seed makes Sunrise Academy, both after this module's own seed has run.
 */
export async function lateSeed(ctx: SeedContext) {
  const zinny = await zinnySuperAdmin();
  await seedSecondInstitute(ctx.today, zinny).catch((e) => console.log(`  marketplace: skipped the second institute's listings (${e instanceof Error ? e.message : e}).`));
  await seedApplicant().catch((e) => console.log(`  marketplace: skipped Sunrise Academy's application (${e instanceof Error ? e.message : e}).`));
}

/** The other courses with recordings, so the recorded shelf looks like a real catalogue. */
const MORE_RECORDINGS: Record<string, { title: string; description: string; pricePaise: number; compareAtPaise?: number }> = {
  "Machine Learning Foundations": {
    title: "Machine Learning Foundations: recorded edition",
    description: "Regression, classification and model evaluation, recorded from our weekday morning batch. Work through the problem sets at your own pace and rewatch the hard parts as often as you need.",
    pricePaise: 599_900,
    compareAtPaise: 799_900,
  },
  "Digital Marketing": {
    title: "Digital Marketing: search, social and email",
    description: "Plan a campaign, write ads that get clicked and read the numbers afterwards. Recorded from our Saturday intensive, with the real campaigns our students ran.",
    pricePaise: 249_900,
  },
  "Python Basics": {
    title: "Python Basics for absolute beginners",
    description: "Programming from zero: variables, loops, functions and files, explained slowly with plenty of small exercises. No maths beyond school level needed.",
    pricePaise: 199_900,
    compareAtPaise: 299_900,
  },
};

async function seedMoreRecordings(heads: Awaited<ReturnType<SeedContext["actorFor"]>>[]) {
  // Each department head lists the courses of their own department.
  for (const head of heads) {
    for (const source of await listableSources(head)) {
      const fields = MORE_RECORDINGS[source.title];
      if (!fields || !source.canSellWhole) continue;
      await createListing(head, { kind: "course", sourceId: source.id, ...fields });
    }
  }
}

/** Seats in the Demo University's own batches: two starting soon, one running, one nearly full and one full. */
async function seedLiveBatches(ctx: SeedContext, buyerId: string) {
  const hema = await ctx.actorFor("hema@demo.edu");
  const mehul = await ctx.actorFor("mehul@demo.edu");
  const live = [
    {
      // Starts next Monday with seats to spare.
      by: hema,
      batch: "Data Analytics / Weekday evening",
      description: "Two hours every weekday evening, taught live. Bring a laptop: you work on real sales and survey data from the first week, and finish with a dashboard of your own.",
      pricePaise: 899_900,
      compareAtPaise: 1_199_900,
      lateJoin: false,
    },
    {
      // Starts next Saturday.
      by: mehul,
      batch: "Digital Marketing / Saturday intensive",
      description: "Four hours every Saturday for working people. Each session ends with a campaign you could run on Monday.",
      pricePaise: 649_900,
      compareAtPaise: null,
      lateJoin: false,
    },
    {
      // Running now, and still taking learners.
      by: hema,
      batch: "Python Basics / Weekday evening",
      description: "Programming from zero in small evening classes. The batch has started; the first weeks are recorded, so late joiners catch up before their first class.",
      pricePaise: 349_900,
      compareAtPaise: null,
      lateJoin: true,
    },
    {
      // Nearly full: 8 of its 10 seats are taken.
      by: hema,
      batch: "Machine Learning Foundations / Morning",
      description: "Regression, classification and model evaluation, taught live every weekday morning with problem sets marked by the faculty.",
      pricePaise: 1_249_900,
      compareAtPaise: null,
      lateJoin: true,
    },
    {
      // Full: shown, but it can't be bought.
      by: hema,
      batch: "Data Analytics / Weekend",
      description: "The weekend batch of Data Analytics, for people who work through the week.",
      pricePaise: 899_900,
      compareAtPaise: null,
      lateJoin: false,
    },
  ];
  const listed = new Map<string, string>();
  for (const { by, batch, ...fields } of live) {
    const batchId = ctx.ids.batches[batch];
    if (!batchId) continue;
    listed.set(batch, (await createBatchListing(by, { batchId, ...fields })).id);
  }

  // Neha takes a seat in the running batch, so her library and her learner app there have classes to join.
  const running = listed.get("Python Basics / Weekday evening");
  if (running) {
    const { orderId } = await startPurchase(buyerId, running);
    await confirmPayment(ctx.universityId, { orderId, gatewayPaymentId: `mock_pay_seed_${orderId.slice(0, 8)}` });
  }
}

/** Two upcoming batches at Riverside College of Commerce, once, if that institute is there. Zinny turns on its selling first. */
async function seedSecondInstitute(today: string, zinny: Actor | null) {
  const db = systemDb();
  const [riverside] = await db.select().from(universities).where(and(eq(universities.slug, "riverside"), eq(universities.status, "active")));
  if (!riverside) return;
  const { state } = await marketplaceAccessOf(riverside.id);
  if (state !== "approved" && zinny && (state === "off" || state === "declined")) {
    await decideSeller(zinny, riverside.id, { to: "approved", review: "none", liveAllowed: true, note: null });
  }
  const [already] = await db.select({ id: mktListings.id }).from(mktListings).where(eq(mktListings.universityId, riverside.id)).limit(1);
  if (already) return;
  const [admin] = await db
    .select({ userId: roleAssignments.userId })
    .from(roleAssignments)
    .where(and(eq(roleAssignments.universityId, riverside.id), eq(roleAssignments.role, "institute_admin")))
    .limit(1);
  if (!admin) return;

  const sys = await loadActor(admin.userId, riverside.id);
  const [existing] = await db.select().from(departments).where(and(eq(departments.universityId, riverside.id), eq(departments.code, "COM")));
  const dept = existing ?? (await createDepartment(sys, { code: "COM", name: "Commerce" }));
  const title = "GST and Tally for Small Businesses";
  const [had] = await db.select().from(courses).where(and(eq(courses.universityId, riverside.id), eq(courses.title, title)));
  const course =
    had ??
    (await createCourse(sys, {
      departmentId: dept.id,
      title,
      description: "Set up books in Tally, raise GST invoices, file returns and close a month, using the accounts of a real trading firm.",
      pricePaise: 6_000_00,
    }));
  // Batches need someone on the department's teaching staff.
  const teacher = await addPerson(sys, { email: "kavita@riverside.edu", name: "Kavita Menon", role: "permanent_faculty", departmentId: dept.id });
  const evening = await createBatch(sys, {
    courseId: course.id,
    name: "Evening batch",
    startDate: addDays(today, 12),
    endDate: addDays(today, 82),
    seatLimit: 25,
    slots: [1, 3, 5].map((weekday) => ({ weekday, startTime: "18:30", endTime: "20:00" })),
    faculty: [{ userId: teacher, role: "permanent_faculty" }],
    meetingUrl: "https://meet.google.com/demo-riverside",
  });
  const sunday = await createBatch(sys, {
    courseId: course.id,
    name: "Sunday batch",
    startDate: addDays(today, 40),
    endDate: addDays(today, 124),
    seatLimit: 18,
    slots: [{ weekday: 7, startTime: "10:00", endTime: "13:00" }],
    faculty: [{ userId: teacher, role: "permanent_faculty" }],
  });
  await updateCourse(sys, course.id, { status: "published" });
  await createBatchListing(sys, {
    batchId: evening.id,
    description: "Three evenings a week, taught live. For shop owners, accountants in training and anyone who keeps a small firm's books.",
    pricePaise: 499_900,
    compareAtPaise: 649_900,
  });
  await createBatchListing(sys, {
    batchId: sunday.id,
    description: "The same course on Sunday mornings, for people who work six days a week.",
    pricePaise: 499_900,
  });
}
