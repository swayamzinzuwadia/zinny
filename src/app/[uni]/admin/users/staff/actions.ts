"use server";
/**
 * People › Staff (admin redesign 4.5, part 12a): change a role in one step, set when a role ends,
 * resend an invitation, send a password reset, remove from the institute. Every service checks
 * its own permission and logs the change.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/forms";
import type { RoleName } from "@/db/schema";
import { attempt, str } from "@/server/action";
import { spaceContext } from "@/server/context";
import { assertCan } from "@/server/authz/engine";
import { ForbiddenError, ValidationError } from "@/server/errors";
import { parseRoleChoice } from "@/server/services/roles";
import { addPerson, changeRole, removeStaff, setRoleEnd, staffMember } from "@/server/services/users";
import { ALLOWED_SCOPES } from "@/server/authz/roles";
import { hrefs } from "@/server/site/context";
import { requestPasswordReset } from "@/modules/identity/auth";
import { resendInvite } from "@/modules/identity/invites";

async function ctx(data: FormData) {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  return { uni, actor };
}

const refresh = (uni: string) => revalidatePath(`/${uni}/admin/users`, "layout");

/** "2026-12-31" as the end of that day in India, the way roles' end dates are kept. */
function endOfDay(day: string): Date | null {
  if (!day) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new ValidationError("Pick the last day of access.");
  return new Date(`${day}T23:59:59+05:30`);
}

/** Invite staff (the sheet on People › Staff): adds the person with the role, which sends the invitation. A role given across the institute takes no department. */
export async function inviteStaffAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    const { role, customRoleId } = parseRoleChoice(str(data, "role"));
    const scoped = customRoleId ? true : (ALLOWED_SCOPES[role as RoleName] ?? []).includes("department");
    await addPerson(actor, {
      name: str(data, "name"),
      email: str(data, "email"),
      phone: str(data, "phone"),
      role: role as RoleName,
      customRoleId,
      departmentId: scoped ? str(data, "departmentId") || null : null,
      endsAt: endOfDay(str(data, "endsAt")),
    });
    refresh(uni);
    return `Invited ${str(data, "name")}. They get an email to set their password.`;
  });
}

/**
 * "Where" on the Change role sheet: `batch:<batchId>:<departmentId>`, `dept:<departmentId>` or `uni`.
 * The sheet starts on the role's own scope (`whereWas`); only a scope the person picked themselves
 * may reach further than before (`widenScope`), so the form's default never widens anyone's reach.
 */
function parseWhere(v: string): { batchId: string | null; departmentId: string | null; level: "batch" | "department" | "university" } {
  const [kind, a, b] = v.split(":");
  if (kind === "batch" && a) return { batchId: a, departmentId: b || null, level: "batch" };
  if (kind === "dept" && a) return { batchId: null, departmentId: a, level: "department" };
  return { batchId: null, departmentId: null, level: "university" };
}

export async function changeRoleAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    const { role, customRoleId } = parseRoleChoice(str(data, "role"));
    const where = parseWhere(str(data, "where"));
    const allowed = customRoleId ? null : (ALLOWED_SCOPES[role as RoleName] ?? []);
    // A role that can't be held where the sheet points is held at the nearest level it can be: a
    // batch's department, or the whole institute. That reaches further, so it is refused unless
    // the person picked "Where" themselves.
    let batchId = where.batchId;
    let departmentId = where.departmentId;
    if (batchId && (customRoleId || !allowed!.includes("batch"))) batchId = null;
    if (!batchId && allowed && !allowed.includes("department")) departmentId = null;
    const a = await changeRole(actor, str(data, "assignmentId"), {
      role: role as RoleName,
      customRoleId,
      batchId,
      departmentId: batchId ? null : departmentId,
      endsAt: endOfDay(str(data, "endsAt")),
      widenScope: str(data, "where") !== str(data, "whereWas"),
    });
    refresh(uni);
    return `Role changed. They now have the new role${a.endsAt ? " until the date you set" : ""}, and the old one is gone.`;
  });
}

export async function setRoleEndAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    const endsAt = endOfDay(str(data, "endsAt"));
    await setRoleEnd(actor, str(data, "assignmentId"), endsAt);
    refresh(uni);
    return endsAt ? "End date saved. Their access stops after that day." : "End date removed. The role stays until someone removes it.";
  });
}

export async function resendStaffInviteAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  return attempt(async () => {
    const r = await resendInvite(actor, str(data, "userId"));
    refresh(uni);
    return r.demoLink ? `Invitation sent to ${r.email}. Demo mode: open it here instead: ${r.demoLink}` : `Invitation sent to ${r.email}.`;
  });
}

/** The same email as "Forgot password" on the sign-in page, sent for them. Needs user.manage_roles and the person in reach as staff. */
export async function staffPasswordResetAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { actor } = await ctx(data);
  return attempt(async () => {
    if (actor.limitedSession) throw new ForbiddenError();
    assertCan(actor, "user.manage_roles", { universityId: actor.universityId! });
    const { person } = await staffMember(actor, str(data, "userId"));
    const r = await requestPasswordReset({ email: person.email, ip: null });
    if (r.status !== "sent") throw new ValidationError("Too many reset emails were asked for just now. Try again in a few minutes.");
    return "demoLink" in r && r.demoLink ? `Demo mode: this site sends no emails, so the reset link is here instead: ${r.demoLink}` : `A password reset link is on its way to ${person.email}.`;
  });
}

export async function removeStaffAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { uni, actor } = await ctx(data);
  let gone = false;
  const res = await attempt(async () => {
    const { removed, kept } = await removeStaff(actor, str(data, "userId"));
    refresh(uni);
    if (kept.length === 0) {
      gone = true;
      return;
    }
    // A HOD takes back only the faculty roles in their department; the rest stay, and we say which.
    return `Took back ${removed === 1 ? "1 role" : `${removed} roles`}. ${kept.join(", ")} ${kept.length === 1 ? "stays" : "stay"}: only an Institute Admin can take ${kept.length === 1 ? "it" : "them"} back.`;
  });
  // Their page is gone with their roles: back to the list.
  if (gone) redirect((await hrefs(uni)).app("/admin/users/staff?removed=1"));
  return res;
}
