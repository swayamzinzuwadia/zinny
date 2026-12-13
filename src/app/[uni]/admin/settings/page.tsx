import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Section } from "@/components/section";
import { ActionLink, Card, Notice } from "@/components/ui";
import { PageHeader } from "@/components/ui";
import { can, reach } from "@/server/authz/engine";
import { menuFor } from "@/server/authz/menu";
import { spaceContext } from "@/server/context";
import { getStudentNoPrefix, ownInstitute } from "@/server/core";
import { todayIn } from "@/server/lib/dates";
import { hrefs } from "@/server/site/context";
import { getJoinSettings } from "@/modules/identity/joining";
import { getSignInSettings } from "@/modules/identity/settings";
import { attendanceThreshold, canSetThreshold } from "@/modules/live-classes/staff";
import { stateLabel } from "@/modules/payments/money";
import { getInvoiceSettings } from "@/modules/payments/settings";
import { instituteSeats, seatAccess } from "@/modules/zinny-team-panel/services/seat-packs";
import { formatDate, todayIST } from "@/modules/zinny-team-panel/lib/format";

export const metadata = { title: "Settings" };

type Row = { label: string; value: ReactNode };
type Group = { key: string; title: string; description?: string; href: string; change: string; rows: Row[] };

const onOff = (on: boolean) => (on ? "On" : "Off");

/** One group of settings as a read summary, with the one place to change it. */
function Summary({ g }: { g: Group }) {
  return (
    <Section title={g.title} description={g.description} action={<ActionLink href={g.href}>{g.change}</ActionLink>}>
      <Card className="py-3">
        <dl className="divide-y divide-line">
          {g.rows.map((r) => (
            <div key={r.label} className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-0.5 py-2.5 first:pt-0 last:pb-0">
              <dt className="w-48 shrink-0 text-meta text-muted">{r.label}</dt>
              <dd className="min-w-0 flex-1 text-body text-ink">{r.value === null || r.value === "" ? <span className="text-muted">Not set</span> : r.value}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </Section>
  );
}

/**
 * Settings › Overview (admin redesign 4.11, part 12c): every setting as a read summary, grouped,
 * each with its current value and the one page that changes it. Nothing is changed here, so no
 * setting lives in two places; settings that belong to the work they affect (the website
 * connection, leaderboard names, the attendance threshold in Live classes › Settings) are listed
 * under "Kept with the work" with a way there.
 */
export default async function SettingsOverview({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university } = await spaceContext(uni);
  const menu = menuFor(actor, university.id);
  if (!menu.some((s) => s.key === "settings")) notFound();
  const base = (await hrefs(uni)).app("/admin");
  const at = { universityId: university.id };
  const manages = can(actor, "settings.manage", at);
  const details = can(actor, "university.update", at);
  const money = can(actor, "finance.view", at);
  const privacy = can(actor, "privacy.manage", at);
  const seats = seatAccess(actor).view;
  const none = Promise.resolve(null);
  const [u, join, signIn, prefix, invoices, plan, threshold] = await Promise.all([
    ownInstitute(actor),
    manages ? getJoinSettings(actor).catch(() => null) : none,
    manages ? getSignInSettings(actor).catch(() => null) : none,
    manages ? getStudentNoPrefix(actor).catch(() => null) : none,
    money ? getInvoiceSettings(actor).catch(() => null) : none,
    seats ? instituteSeats(actor, todayIST()).catch(() => null) : none,
    canSetThreshold(actor) ? attendanceThreshold(actor).catch(() => null) : none,
  ]);
  const yy = todayIn(university.timezone).slice(2, 4);
  // More students than the plan allows: said once, at the top, in the warning tone, with the way to fix it.
  const cap = plan?.licence?.studentCap ?? null;
  const overPlan = plan && cap !== null && plan.usage.students > cap ? { students: plan.usage.students, cap } : null;

  const groups: Group[] = [];
  if (details)
    groups.push({
      key: "institute",
      title: "Institute details",
      href: `${base}/settings/institute`,
      change: "Change details",
      rows: [
        { label: "Name", value: u.name },
        { label: "Legal name", value: u.legalName },
        { label: "GSTIN and state", value: [u.gstin, stateLabel(u.stateCode)].filter(Boolean).join(" · ") },
        { label: "Colour and logo", value: [u.primaryColor ? `Colour ${u.primaryColor}` : "Zinny green", u.logoUrl ? "Logo set" : "Initials, no logo"].join(" · ") },
      ],
    });
  if (plan)
    groups.push({
      key: "plan",
      title: "Plan and usage",
      href: `${base}/settings/seats`,
      change: "Open plan and usage",
      rows: plan.licence
        ? [
            { label: "Plan", value: `${plan.planName}, ${formatDate(plan.licence.startDate)} to ${formatDate(plan.licence.endDate)}` },
            { label: "Students", value: `${plan.usage.students} of ${plan.licence.studentCap ?? "unlimited"} allowed by your plan` },
            { label: "Staff", value: `${plan.usage.staff} of ${plan.licence.staffCap ?? "unlimited"} allowed by your plan` },
          ]
        : [{ label: "Plan", value: "No Zinny licence yet" }],
    });
  if (join || signIn)
    groups.push({
      key: "joining",
      title: "Sign-in and joining",
      href: `${base}/settings/joining`,
      change: "Change sign-in and joining",
      rows: [
        ...(join ? [{ label: "Joining code", value: <span className="tabular font-medium tracking-widest">{join.code}</span> }, { label: "When a student uses it", value: join.mode === "approval" ? "Someone accepts them first" : "They join straight away" }] : []),
        ...(signIn ? [{ label: "Sign in with a mobile number", value: onOff(signIn.phoneSignIn) }, { label: "Students making their own account", value: onOff(signIn.selfSignup) }] : []),
      ],
    });
  if (prefix)
    groups.push({
      key: "students",
      title: "Student records",
      href: `${base}/settings/students`,
      change: "Change student IDs",
      rows: [{ label: "Student ID format", value: <span className="tabular">{`${prefix}/${yy}/0042`}</span> }],
    });
  if (invoices)
    groups.push({
      key: "invoices",
      title: "Invoices and GST",
      href: `${base}/settings/invoices`,
      change: invoices.canEdit ? "Change invoices and GST" : "Open invoices and GST",
      rows: [
        { label: "GST", value: invoices.gstEnabled ? "Charged on fees" : "Not charged" },
        { label: "SAC code", value: <span className="font-mono">{invoices.sacCode}</span> },
        { label: "Invoice footer", value: invoices.invoiceFooter ? "Set" : "None" },
      ],
    });
  if (manages)
    groups.push({
      key: "notifications",
      title: "Notifications",
      href: `${base}/settings/notifications`,
      change: "Change notifications",
      rows: [{ label: "What reaches people", value: "By email, SMS and WhatsApp, with the wording of each message" }],
    });
  if (privacy)
    groups.push({
      key: "privacy",
      title: "Privacy",
      href: `${base}/settings/privacy`,
      change: "Open privacy",
      rows: [{ label: "Data requests and retention", value: "Requests from students and how long records are kept" }],
    });

  const elsewhere: { label: string; where: string; href: string; now?: string }[] = [
    ...(can(actor, "connection.manage", at) ? [{ label: "Your own website's connection", where: "Website › Connection", href: `${base}/settings/website` }] : []),
    // Its one home is Live classes › Settings (admin redesign 4.13, part 8): this only points there.
    ...(canSetThreshold(actor) ? [{ label: "Attendance threshold", where: "Live classes › Settings", href: `${base}/live/settings`, ...(threshold !== null && { now: `${threshold}% for every batch` }) }] : []),
    ...(reach(actor, "leaderboard.view", university.id).all ? [{ label: "How student names show on the leaderboard", where: "Courses › Leaderboard", href: `${base}/leaderboards` }] : []),
    ...(can(actor, "role.manage", at) ? [{ label: "What each role can do", where: "People › Roles and permissions", href: `${base}/users/roles` }] : []),
  ];

  return (
    <div className="max-w-standard">
      <PageHeader title="Settings" subtitle="Every institute-wide setting and what it is now. Each has one place where it changes." />
      <div className="space-y-8">
        {overPlan && (
          <Notice tone="warn">
            You have {overPlan.students} students and your plan allows {overPlan.cap}. Add a seat pack or choose a bigger plan so new students can join.{" "}
            <ActionLink href={`${base}/settings/seats`} icon="forward">
              Open plan and usage
            </ActionLink>
          </Notice>
        )}
        {groups.map((g) => (
          <Summary key={g.key} g={g} />
        ))}
        {elsewhere.length > 0 && (
          <Section title="Kept with the work" description="These settings live next to what they affect.">
            <Card className="py-1">
              <ul className="divide-y divide-line">
                {elsewhere.map((e) => (
                  <li key={e.label} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                    <span className="min-w-0">
                      <span className="block text-body text-ink">{e.label}</span>
                      <span className="block text-meta text-muted">{e.now ? `${e.now} · ${e.where}` : e.where}</span>
                    </span>
                    <ActionLink href={e.href}>{`Open ${e.where.split(" › ").pop()}`}</ActionLink>
                  </li>
                ))}
              </ul>
            </Card>
          </Section>
        )}
      </div>
    </div>
  );
}
