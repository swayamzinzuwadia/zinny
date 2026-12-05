import { Sheet, SheetForm } from "@/components/sheet";
import { Field, Input } from "@/components/ui";
import { PASSWORD_MIN } from "@/server/auth/passwords";
import { setPasswordAction, updatePersonAction } from "../actions";

/*
 * The sheets a Super Admin opens on a person, wherever people are listed: "Edit details" and
 * "Set password". They live in the address (`?sheet=edit-person&person=<id>`), so the list
 * renders the one asked for. The actions check again that the person may do this.
 */

export const EDIT_PERSON = "edit-person";
export const SET_PASSWORD = "set-password";

type Person = { userId: string; name: string; email: string; phone: string | null };

export function EditPersonSheet({ person }: { person: Person }) {
  return (
    <Sheet id={EDIT_PERSON} params={["person"]} title={`Edit ${person.name}`} size="simple" description="Changes are logged in the platform log and the institute's log, with what changed.">
      <SheetForm action={updatePersonAction} submitLabel="Save details">
        <input type="hidden" name="userId" value={person.userId} />
        <Field label="Name">
          <Input name="name" defaultValue={person.name} required minLength={2} maxLength={120} autoComplete="off" />
        </Field>
        <Field label="Email" hint="They sign in with this. It must not belong to another account.">
          <Input name="email" type="email" defaultValue={person.email} required autoComplete="off" />
        </Field>
        <Field label="Mobile" hint="Leave empty to remove it. Ten-digit numbers are saved as +91.">
          <Input name="phone" type="tel" defaultValue={person.phone ?? ""} autoComplete="off" />
        </Field>
      </SheetForm>
    </Sheet>
  );
}

export function SetPasswordSheet({ person }: { person: Person }) {
  return (
    <Sheet
      id={SET_PASSWORD}
      params={["person"]}
      title={`Set a password for ${person.name}`}
      size="simple"
      description="The password is never stored in the log or shown again, so pass it on safely. Your name is logged in the platform log and the institute's log."
    >
      <SheetForm action={setPasswordAction} submitLabel="Set password" pendingText="Setting…">
        <input type="hidden" name="userId" value={person.userId} />
        <Field label="New password" hint={`At least ${PASSWORD_MIN} characters. Common passwords are refused.`}>
          <Input name="password" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} />
        </Field>
        <Field label="Type it again">
          <Input name="confirm" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} />
        </Field>
        <label className="flex items-start gap-3 text-body">
          <input type="checkbox" name="signOutEverywhere" defaultChecked className="mt-0.5 size-4 shrink-0 accent-brand" />
          <span>
            <span className="font-medium text-ink">Sign them out everywhere</span>
            <span className="block text-meta text-muted">Ends every session they have open, so only the new password gets in.</span>
          </span>
        </label>
      </SheetForm>
    </Sheet>
  );
}
