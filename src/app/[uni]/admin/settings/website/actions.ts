"use server";
/** Website connection: make and revoke keys, and choose where each website course's students go. */
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/forms";
import { attempt, str } from "@/server/action";
import { spaceContext } from "@/server/context";
import { createApiKey, revokeApiKey } from "@/server/core";
import { chooseForCourse } from "@/modules/connect/courses";

async function ctx(data: FormData) {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  return { actor, uni, path: `/${uni}/admin/settings/website` };
}

/** What the key form gets back: the key itself, once, when one was made. It is never stored or logged. */
export type KeyState = (NonNullable<ActionState> & { key?: string; mode?: "live" | "test" }) | null;

export async function makeKeyAction(_: KeyState, data: FormData): Promise<KeyState> {
  const { actor, path } = await ctx(data);
  let made: { key: string; mode: "live" | "test" } | null = null;
  const state = await attempt(async () => {
    const mode = str(data, "mode") === "test" ? "test" : "live";
    const r = await createApiKey(actor, { name: str(data, "name") || (mode === "test" ? "Test key" : "Website"), mode });
    made = { key: r.key, mode };
    revalidatePath(path);
    return mode === "test" ? "Your test key is ready. Copy it now: it is shown only this once." : "Your key is ready. Copy it now: it is shown only this once.";
  });
  return made ? { ...state!, ...(made as { key: string; mode: "live" | "test" }) } : state;
}

export async function revokeKeyAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { actor, path } = await ctx(data);
  return attempt(async () => {
    await revokeApiKey(actor, str(data, "keyId"));
    revalidatePath(path);
    return "The key is revoked. A website still using it will be refused.";
  });
}

export async function chooseAction(_: ActionState, data: FormData): Promise<ActionState> {
  const { actor, uni, path } = await ctx(data);
  return attempt(async () => {
    const choice = str(data, "choice");
    await chooseForCourse(actor, str(data, "courseId"), choice === "ask" ? "ask" : { batchId: choice });
    revalidatePath(path);
    revalidatePath(`/${uni}/admin/users/admissions`);
    return choice === "ask" ? "Saved. Students who buy this course will wait in Arrivals for you." : "Saved. Students who buy this course go into that batch.";
  });
}
