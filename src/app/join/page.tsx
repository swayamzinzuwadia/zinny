import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Badge, Field, Input, Notice, Select, ActionLink } from "@/components/ui";
import { clientInfo, currentUserId } from "@/server/auth/session";
import { guardFailure, guardLockedUntil, joinCodeGuard, joinCodeLockedMessage } from "@/server/security/limits";
import { siteContext } from "@/server/site/context";
import { findInstituteByCode, myJoinRequests } from "@/modules/identity/joining";
import { AuthShell } from "@/modules/identity/components/auth-shell";
import { InstituteCodeForm } from "@/modules/identity/components/auth-forms";
import { cancelJoinAction, joinAction } from "./actions";

export const metadata = { title: "Join an institute" };

const STATUS: Record<string, { label: string; tone: "info" | "brand" | "neutral" | "danger" }> = {
  pending: { label: "Waiting", tone: "info" },
  approved: { label: "Accepted", tone: "brand" },
  rejected: { label: "Not accepted", tone: "danger" },
  cancelled: { label: "Withdrawn", tone: "neutral" },
};

/**
 * For someone who already has a Zinny account (a marketplace learner, or a student of another
 * institute): enter a joining code, pick a department, and join or send a request. On an
 * institute's own address only that institute's code works, and only its requests show.
 */
export default async function JoinPage({ searchParams }: { searchParams: Promise<{ code?: string; sent?: string }> }) {
  const userId = await currentUserId();
  if (!userId) redirect("/login?next=/join");
  const sp = await searchParams;
  const site = await siteContext();
  const only = site.kind === "institute" ? site.universityId : null;
  const code = (sp.code ?? "").trim();
  // A matching code shows the institute's name, so wrong codes count towards a lock-out.
  const guard = joinCodeGuard({ ip: (await clientInfo()).ip, userId });
  let locked = code ? await guardLockedUntil(guard) : null;
  const [target, requests] = await Promise.all([code && !locked ? findInstituteByCode(code, only) : null, myJoinRequests(userId, only)]);
  if (code && !locked && !target) locked = await guardFailure(guard);

  const history = requests.length > 0 && (
    <div className="mt-8">
      <h2 className="mb-3 text-[15px] font-medium">Your requests</h2>
      <ul className="space-y-2">
        {requests.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-line bg-surface px-4 py-3 text-[14px]">
            <span className="font-medium">{r.institute}</span>
            <Badge tone={STATUS[r.status]?.tone ?? "neutral"}>{STATUS[r.status]?.label ?? r.status}</Badge>
            {r.status === "approved" && (
              <ActionLink href={only ? "/learn" : `/${r.slug}/learn`} className="ml-auto">
                Open
              </ActionLink>
            )}
            {r.status === "pending" && (
              <ActionForm action={cancelJoinAction} className="ml-auto">
                <input type="hidden" name="requestId" value={r.id} />
                <SubmitButton variant="ghost" size="sm" pendingText="Withdrawing…">
                  Withdraw
                </SubmitButton>
              </ActionForm>
            )}
            {r.decisionNote && <p className="w-full text-[13px] text-muted">{r.decisionNote}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
  const back = !only && (
    <p className="mt-6 text-[14px] text-muted">
      <ActionLink href="/marketplace" icon="back">
        Back to the marketplace
      </ActionLink>
    </p>
  );

  if (target) {
    return (
      <AuthShell
        title={`Join ${target.name}`}
        subtitle={target.joinMode === "approval" ? "They accept each new student. We'll let you know when they answer." : "You'll join straight away."}
      >
        <ActionForm action={joinAction} className="space-y-4">
          <input type="hidden" name="code" value={target.code} />
          {target.departments.length > 0 && (
            <Field label="Your department" hint="Your institute confirms which departments you belong to.">
              <Select name="departmentId" defaultValue="">
                <option value="">I&apos;m not sure</option>
                {target.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {target.joinMode === "approval" && (
            <Field label="A note for the institute" hint="Optional. For example, your roll number or class.">
              <Input name="message" maxLength={300} />
            </Field>
          )}
          <SubmitButton pendingText="Sending…">{target.joinMode === "approval" ? "Send request" : `Join ${target.name}`}</SubmitButton>
        </ActionForm>
        <p className="mt-4 text-[14px] text-muted">
          <Link href="/join" className="text-brand hover:underline">
            Use a different code
          </Link>
        </p>
        {history}
        {back}
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={sp.sent ? "Request sent" : "Join an institute"}
      subtitle={
        sp.sent
          ? only
            ? "The institute will accept or decline it. We'll let you know when they answer."
            : "The institute will accept or decline it. Until then, the marketplace is yours to use."
          : "Enter the joining code your institute gave you."
      }
    >
      {locked && (
        <div className="mb-4" role="alert">
          <Notice tone="warn">{joinCodeLockedMessage(locked)}</Notice>
        </div>
      )}
      <InstituteCodeForm code={code} notFound={!!code && !locked} action="/join" />
      {history}
      {back}
    </AuthShell>
  );
}
