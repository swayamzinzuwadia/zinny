"use server";
/** Settings › Institute details (admin redesign 4.11, part 12c). `updateOwnInstitute` checks university.update first and logs the change. */
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/forms";
import { attempt, str } from "@/server/action";
import { spaceContext } from "@/server/context";
import { updateOwnInstitute } from "@/server/core";

export async function saveInstituteAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    await updateOwnInstitute(actor, {
      name: str(data, "name"),
      legalName: str(data, "legalName"),
      address: String(data.get("address") ?? ""),
      gstin: str(data, "gstin"),
      stateCode: str(data, "stateCode"),
      primaryColor: str(data, "primaryColor"),
      logoUrl: str(data, "logoUrl"),
    });
    // The name and logo show in the panel's own frame too.
    revalidatePath(`/${uni}/admin`, "layout");
    return "Institute details saved. They're in the activity log.";
  });
}
