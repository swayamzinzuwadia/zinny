import { ActionForm, SubmitButton } from "@/components/forms";
import { ActionLink, Card, Field, Input, Select } from "@/components/ui";
import type { StudentRecord } from "@/contracts/core";
import type { MoveChoice } from "@/server/services/enrolment";
import { graduateAction, linkParentAction, studentDepartmentsAction } from "../../../actions";
import { showPhone } from "../parts";
import { Unfold } from "../student-motion";
import { bringBackAction, editDetailsAction, markLeftAction, moveBatchAction, removeFromBatchAction, sendSignInLinkAction, signOutAction } from "./actions";

type Dept = { id: string; name: string };

/**
 * Everything staff can do with one student, as a row of buttons under their card. A button
 * that needs more than a click opens its form right under the row. What a viewer may not do
 * is simply not there.
 */
export function ActionsRow({
  uni,
  base,
  institute,
  student: s,
  departments,
  admitDepts,
  moves,
  manages,
  canGraduate,
  canLinkParent,
  showArrivals,
  erased,
}: {
  uni: string;
  base: string;
  institute: string;
  student: StudentRecord;
  /** The departments the student belongs to. */
  departments: Dept[];
  /** The departments this viewer admits students to. */
  admitDepts: Dept[];
  /** The seats this viewer may move or end. */
  moves: MoveChoice[];
  /** The viewer admits students of one of this student's departments: they may edit, send a link, sign out, mark as left. */
  manages: boolean;
  canGraduate: boolean;
  canLinkParent: boolean;
  showArrivals: boolean;
  /** The record was erased at the person's request: it can't be brought back. */
  erased: boolean;
}) {
  const ids = (
    <>
      <input type="hidden" name="uni" value={uni} />
      <input type="hidden" name="studentId" value={s.id} />
    </>
  );
  const first = s.displayName.trim().split(/\s+/)[0] || s.displayName;
  const left = s.status === "left";
  // 4.5: Edit details, Move batch and Send sign-in link (the one primary) show; the rest is under More.
  const more = moves.length > 0 || (manages && !left) || admitDepts.length > 0 || canLinkParent || canGraduate;

  return (
    <div className="mt-5 flex flex-wrap items-start gap-x-2 gap-y-2">
      {showArrivals && <ActionLink href={`${base}/users/admissions?queue=paid`}>Open Paid, no seat yet</ActionLink>}

      {manages && !erased && (
        <Unfold label="Edit details" icon="edit" panelClassName="order-last">
          <Card className="mt-2">
            <ActionForm action={editDetailsAction} resetOnSuccess={false} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {ids}
              <Field label="Name">
                <Input name="displayName" defaultValue={s.displayName} required minLength={2} maxLength={200} />
              </Field>
              <Field label="Mobile">
                <Input name="contactPhone" type="tel" defaultValue={s.contactPhone ? showPhone(s.contactPhone) : ""} maxLength={20} />
              </Field>
              <Field label="Email">
                <Input name="contactEmail" type="email" defaultValue={s.contactEmail ?? ""} maxLength={320} />
              </Field>
              <Field label="Guardian's name">
                <Input name="guardianName" defaultValue={s.guardianName ?? ""} maxLength={200} />
              </Field>
              <Field label="Guardian's mobile">
                <Input name="guardianPhone" type="tel" defaultValue={s.guardianPhone ? showPhone(s.guardianPhone) : ""} maxLength={20} />
              </Field>
              <Field label="School">
                <Input name="school" defaultValue={s.school ?? ""} maxLength={200} />
              </Field>
              <Field label="City">
                <Input name="city" defaultValue={s.city ?? ""} maxLength={120} />
              </Field>
              <div className="sm:col-span-2 lg:col-span-3">
                <p className="mb-3 text-meta text-muted">This is your institute&apos;s copy of {first}&apos;s details. Changing it never changes how {first} signs in.</p>
                <SubmitButton variant="secondary">Save details</SubmitButton>
              </div>
            </ActionForm>
          </Card>
        </Unfold>
      )}

      {moves.length > 0 && !left && (
        <Unfold label="Move batch" icon="move" panelClassName="order-last">
          <Card className="mt-2 max-w-2xl space-y-5">
            {moves.map((m) => (
              <ActionForm key={m.enrolmentId} action={moveBatchAction} className="space-y-2.5">
                <input type="hidden" name="uni" value={uni} />
                <input type="hidden" name="enrolmentId" value={m.enrolmentId} />
                <p className="text-body">
                  From <span className="font-medium">{m.courseTitle}, {m.batchName}</span>
                </p>
                {m.batches.length === 0 ? (
                  <p className="text-meta text-muted">There is no other open batch of {m.courseTitle} to move to.</p>
                ) : (
                  <>
                    <Select name="toBatchId" defaultValue="" aria-label={`Move from ${m.batchName} to`} required>
                      <option value="">Pick the batch to move to</option>
                      {m.batches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                          {b.timings ? ` · ${b.timings}` : ""} · {b.seatsLeft === 0 ? "full" : `${b.seatsLeft} ${b.seatsLeft === 1 ? "seat" : "seats"} left`}
                        </option>
                      ))}
                    </Select>
                    <p className="text-meta text-muted">A full batch, or one that clashes with another class of {first}&apos;s, is refused.</p>
                    <SubmitButton size="sm" variant="secondary" icon="move" pendingText="Moving…">
                      Move to this batch
                    </SubmitButton>
                  </>
                )}
              </ActionForm>
            ))}
          </Card>
        </Unfold>
      )}

      {manages && !left && (
        <ActionForm action={sendSignInLinkAction} confirm={`Email ${first} a link that signs them in to ${institute}? It goes to the email they sign in with.`}>
          {ids}
          {/* The header's one primary action (4.5); everything rarer is under More. */}
          <SubmitButton icon="send" pendingText="Sending…">
            Send sign-in link
          </SubmitButton>
        </ActionForm>
      )}

      {more && (
        <Unfold label="More" icon="settings" panelClassName="order-last">
          <Card className="mt-2 grid gap-6 sm:grid-cols-2">
            {moves.length > 0 && (
              <div className="space-y-3 sm:col-span-2">
                <h3 className="text-body font-medium">Remove from a batch</h3>
                <p className="text-meta text-muted">The seat becomes free. {first}&apos;s attendance, marks, payments and invoices stay, and {first} stays your student.</p>
                {moves.map((m) => (
                  <ActionForm key={m.enrolmentId} action={removeFromBatchAction} confirm={`Remove ${s.displayName} from ${m.batchName}? The seat becomes free.`} className="space-y-2.5">
                    {ids}
                    <input type="hidden" name="enrolmentId" value={m.enrolmentId} />
                    <Field label={`Why ${first} is leaving ${m.courseTitle}, ${m.batchName}`}>
                      <Input name="reason" required minLength={3} maxLength={300} placeholder="Moved to another city" />
                    </Field>
                    <SubmitButton size="sm" variant="quietDanger" pendingText="Removing…">
                      {`Remove from ${m.batchName}`}
                    </SubmitButton>
                  </ActionForm>
                ))}
              </div>
            )}
            {manages && !left && (
              <ActionForm action={signOutAction} confirm={`Sign ${first} out on every phone and browser?`} className="space-y-2">
                {ids}
                <h3 className="text-body font-medium">Sign out everywhere</h3>
                <p className="text-meta text-muted">For a lost phone or a shared computer. {first} signs in again on each phone and browser.</p>
                <SubmitButton size="sm" variant="secondary" icon="hide" pendingText="Signing out…">
                  Sign out everywhere
                </SubmitButton>
              </ActionForm>
            )}
            {admitDepts.length > 0 && (
              <ActionForm action={studentDepartmentsAction} className="space-y-2">
                <input type="hidden" name="uni" value={uni} />
                <input type="hidden" name="userId" value={s.userId} />
                <h3 className="text-body font-medium">Departments</h3>
                <p className="text-meta text-muted">A student sees the courses of their departments.</p>
                {admitDepts.map((d) => (
                  <label key={d.id} className="flex items-center gap-2 text-body">
                    <input type="checkbox" name="studentDepartmentId" value={d.id} defaultChecked={departments.some((x) => x.id === d.id)} className="h-4 w-4 accent-brand" />
                    {d.name}
                  </label>
                ))}
                {/* Departments this viewer can't change stay as they are. */}
                {departments
                  .filter((x) => !admitDepts.some((d) => d.id === x.id))
                  .map((x) => (
                    <input key={x.id} type="hidden" name="studentDepartmentId" value={x.id} />
                  ))}
                <SubmitButton size="sm" variant="secondary">
                  Save departments
                </SubmitButton>
              </ActionForm>
            )}
            {canLinkParent && (
              <ActionForm action={linkParentAction} className="space-y-2">
                <input type="hidden" name="uni" value={uni} />
                <input type="hidden" name="userId" value={s.userId} />
                <h3 className="text-body font-medium">Parent</h3>
                <p className="text-meta text-muted">A parent gets a read-only view of this student.</p>
                <Input name="parentName" placeholder="Parent's name" aria-label="Parent's name" required />
                <Input name="parentEmail" type="email" placeholder="Parent's email" aria-label="Parent's email" required />
                <SubmitButton size="sm" variant="secondary">
                  Link parent
                </SubmitButton>
              </ActionForm>
            )}
            {canGraduate && (
              <ActionForm action={graduateAction} confirm={`Move ${s.displayName} to alumni? Program courses will be removed; certificates stay.`} className="space-y-2">
                <input type="hidden" name="uni" value={uni} />
                <input type="hidden" name="userId" value={s.userId} />
                <h3 className="text-body font-medium">Alumni</h3>
                <p className="text-meta text-muted">For a student who has finished. Program courses are removed; certificates stay.</p>
                <SubmitButton size="sm" variant="secondary" icon="forward">
                  Graduate to alumni
                </SubmitButton>
              </ActionForm>
            )}
            {manages && !erased && !left && (
              <ActionForm
                action={markLeftAction}
                confirm={`Mark ${s.displayName} as left? They will no longer be able to open ${institute}'s portal. Their seats, attendance, marks and invoices stay; remove them from a batch to free its seat.`}
                className="space-y-2"
              >
                {ids}
                <h3 className="text-body font-medium">Mark as left</h3>
                <p className="text-meta text-muted">{first} can no longer open {institute}&apos;s portal. Every record stays, and you can bring {first} back.</p>
                <SubmitButton size="sm" variant="quietDanger" icon="archive" pendingText="Saving…">
                  Mark as left
                </SubmitButton>
              </ActionForm>
            )}
          </Card>
        </Unfold>
      )}

      {manages && !erased && left && (
        <ActionForm action={bringBackAction}>
          {ids}
          <SubmitButton variant="secondary" icon="restore" pendingText="Bringing back…">
            Bring back
          </SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
