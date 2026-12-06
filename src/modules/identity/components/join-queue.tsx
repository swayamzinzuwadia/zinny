import { ActionForm } from "@/components/forms";
import { formatDate } from "@/components/format";
import { statusTone } from "@/components/status";
import { Avatar, Badge, ButtonLabel, Card, CardTitle, Notice, buttonClass, inputClass } from "@/components/ui";
import type { AdmissionsQueueProps } from "@/contracts/module";
import { reach } from "@/server/core";
import { listDepartments } from "@/server/services/departments";
import { formatWhen } from "../emails";
import { decideJoinAction } from "../join-actions";
import { listJoinRequests } from "../joining";

/**
 * People › Admissions › Asked to join (admissionsQueues.join, admin redesign 4.5): students who
 * used the institute's joining code and wait to be let in. Accepting puts them in the ticked
 * departments; they then see those departments' courses only. Admins see every request; a HOD
 * the ones for their department. Was the Join requests page.
 */
export async function JoinQueue({ uni, actor, university, searchParams }: AdmissionsQueueProps) {
  const done = typeof searchParams.done === "string" ? searchParams.done.slice(0, 300) : null;
  const r = reach(actor, "user.admit", university.id);
  const [pending, decided, allDepartments] = await Promise.all([listJoinRequests(actor, "pending"), listJoinRequests(actor, "decided"), listDepartments(actor)]);
  const mine = allDepartments.filter((d) => r.all || r.departmentIds.has(d.id));
  const deptName = new Map(allDepartments.map((d) => [d.id, d.name]));
  const tz = university.timezone;

  return (
    <div className="space-y-4">
      {done && <Notice>{done}</Notice>}
      {pending.length === 0 ? (
        <p className="text-body text-muted">Nobody is asking to join. New requests appear here, and on Home.</p>
      ) : (
        <p className="text-body text-muted">
          {r.all ? "Students who used your joining code. Accept them into their departments: they see only those departments' courses." : "Students asking to join your department. Accept them, and they see your department's courses."}
        </p>
      )}
      {pending.map((q) => (
        <Card key={q.id}>
          <div className="flex items-start gap-3">
            <Avatar name={q.name} />
            <div className="min-w-0 flex-1">
              <div className="font-medium">{q.name}</div>
              <div className="text-meta break-all text-muted">{q.email}</div>
              <div className="mt-1 text-meta text-muted">
                Asked {formatWhen(q.createdAt, tz)}
                {q.departmentId && deptName.has(q.departmentId) ? ` · for ${deptName.get(q.departmentId)}` : " · didn't pick a department"}
              </div>
              {q.message && <p className="mt-2 rounded-control bg-canvas px-3 py-2 text-body">“{q.message}”</p>}
            </div>
          </div>
          <ActionForm action={decideJoinAction} className="mt-4 space-y-3">
            <input type="hidden" name="uni" value={uni} />
            <input type="hidden" name="requestId" value={q.id} />
            <input type="hidden" name="name" value={q.name} />
            <fieldset>
              <legend className="mb-1.5 text-meta font-medium">Departments</legend>
              <div className="flex flex-wrap gap-2">
                {mine.map((d) => (
                  <label key={d.id} className="cursor-pointer">
                    <input type="checkbox" name="departmentId" value={d.id} defaultChecked={d.id === q.departmentId} className="peer sr-only" />
                    <span className="inline-flex h-9 items-center rounded-chip border border-line px-3.5 text-meta peer-checked:border-brand peer-checked:bg-brand-soft peer-checked:font-medium peer-checked:text-brand-strong peer-focus-visible:ring-2 peer-focus-visible:ring-brand">
                      {d.name}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <input name="note" maxLength={300} placeholder="A note for the student (optional)" aria-label="A note for the student" className={inputClass} />
            <div className="flex flex-wrap gap-2">
              <button type="submit" name="choice" value="accept" className={buttonClass("primary", "sm")}>
                <ButtonLabel>Accept into ticked departments</ButtonLabel>
              </button>
              <button type="submit" name="choice" value="decline" className={buttonClass("quiet", "sm")}>
                <ButtonLabel>Decline</ButtonLabel>
              </button>
            </div>
          </ActionForm>
        </Card>
      ))}

      {decided.length > 0 && (
        <Card>
          <CardTitle>Answered</CardTitle>
          <ul className="divide-y divide-line text-body">
            {decided.map((q) => {
              const s = statusTone("request", q.status === "approved" ? "accepted" : "declined");
              return (
                <li key={q.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                  <span className="font-medium">{q.name}</span>
                  <span className="min-w-0 truncate text-muted">{q.email}</span>
                  <Badge tone={s.tone}>{s.label}</Badge>
                  {q.decidedAt && <span className="ml-auto text-meta text-muted">{formatDate(q.decidedAt, { timeZone: tz })}</span>}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
