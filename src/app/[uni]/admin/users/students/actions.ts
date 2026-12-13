"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/forms";
import { attempt, str } from "@/server/action";
import { spaceContext } from "@/server/context";
import { setStudentNoPrefix } from "@/server/core";

/** Settings: the letters new student IDs start with. */
export async function setStudentNoPrefixAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    const out = await setStudentNoPrefix(actor, str(data, "prefix"));
    revalidatePath(`/${uni}/admin/settings`, "layout");
    return out.changed ? `New student IDs start with ${out.prefix}. The IDs students already have stay as they are.` : `Student IDs already start with ${out.prefix}.`;
  });
}
