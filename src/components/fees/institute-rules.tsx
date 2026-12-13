import type { ReactNode } from "react";
import type { FormAction } from "@/components/forms";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Badge, Card } from "@/components/ui";
import type { InstituteFeeRules } from "@/server/core";
import { describeLateFees, describeLimits, describeReminders } from "./describe";
import { FollowOrOwn } from "./fold";
import { LateFeeFields, LimitFields, ReminderFields } from "./rule-fields";

type Group = "reminders" | "lateFees" | "limits";
const TITLE: Record<Group, string> = { reminders: "Reminders", lateFees: "Late fees", limits: "Limits" };
const SAVE: Record<Group, string> = { reminders: "Save reminders", lateFees: "Save late fees", limits: "Save limits" };

/**
 * One institute's fee rules, a card per group: what is in force and where it comes from,
 * and, where this viewer may change it, Zinny's default or the institute's own values.
 * `viewer` decides the words: the Zinny team speaks of "this institute", the institute of "you".
 */
export function InstituteRuleCards({
  rules,
  universityId,
  action,
  viewer,
  manages = true,
}: {
  rules: InstituteFeeRules;
  universityId: string;
  action: FormAction;
  viewer: "zinny" | "institute";
  /** The institute's viewer holds Finance in full (not only view). */
  manages?: boolean;
}) {
  const describe = { reminders: describeReminders, lateFees: describeLateFees, limits: describeLimits } as const;
  const card = (g: Group, fields: (value: never) => ReactNode) => {
    const own = rules.own[g];
    const zinnyValue = rules.zinny[g];
    const inForce = rules.inForce[g];
    const fromInstitute = rules.inForce.source[g] === "institute";
    const zinnySet = rules.own.setByZinny.includes(g);
    const ownLabel = viewer === "zinny" ? "Its own" : "Our own";
    return (
      <Card key={g} className="p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[16px] font-medium">{TITLE[g]}</h2>
          <Badge tone={fromInstitute ? "brand" : "neutral"}>{fromInstitute ? (zinnySet && viewer === "institute" ? "Set by Zinny for you" : zinnySet ? "Set by Zinny" : ownLabel) : "Zinny's default"}</Badge>
        </div>
        <p className="mb-4 mt-0.5 text-[13px] text-muted">In force: {describe[g](inForce as never)}</p>
        {rules.mayChange[g] ? (
          <ActionForm action={action} resetOnSuccess={false} className="space-y-4">
            <input type="hidden" name="group" value={g} />
            <input type="hidden" name="universityId" value={universityId} />
            <FollowOrOwn
              defaultOwn={own !== null}
              zinnySays={describe[g](zinnyValue as never)}
              ownLabel={ownLabel}
              ownDetail={own !== null ? describe[g](own as never) : viewer === "zinny" ? "Values for this institute only" : "Values for your institute only"}
            >
              {fields((own ?? zinnyValue) as never)}
            </FollowOrOwn>
            {viewer === "zinny" && g !== "limits" && <p className="text-[13px] text-muted">Values you set here always count, and the institute can&apos;t change them.</p>}
            <SubmitButton pendingText="Saving…">{SAVE[g]}</SubmitButton>
          </ActionForm>
        ) : (
          <p className="text-[14px] text-muted">{whyNot(g, viewer, manages, zinnySet, own !== null && !fromInstitute)}</p>
        )}
      </Card>
    );
  };
  return (
    <div className="space-y-4">
      {card("reminders", (v) => <ReminderFields value={v} />)}
      {card("lateFees", (v) => <LateFeeFields value={v} />)}
      {card("limits", (v) => <LimitFields value={v} />)}
    </div>
  );
}

function whyNot(g: Group, viewer: "zinny" | "institute", manages: boolean, zinnySet: boolean, keptUnused: boolean) {
  const what = g === "reminders" ? "reminders" : g === "lateFees" ? "late fees" : "limits";
  if (viewer === "zinny") return "Only the Super Admin or Zinny's Finance team can change these.";
  if (!manages && g !== "limits") return "Only people who manage Finance at your institute can change these.";
  if (g === "limits") return "Zinny sets the limits: the most instalments, the smallest instalment and the most a concession may take off. Ask Zinny if you need different ones.";
  if (zinnySet) return `Zinny set your ${what}. Ask Zinny if you need them changed.`;
  return `Zinny sets the ${what} for every institute just now.${keptUnused ? " The values you set before are kept, for if Zinny lets institutes set them again." : ""}`;
}
