"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/forms";
import { attempt, num, str } from "@/server/action";
import { spaceContext } from "@/server/context";
import { createBatchWithTeachers } from "@/server/services/quick-course";
import type { Slot } from "@/server/services/schedule";

/** Each ticked day (day=1..7) with its own times (start1, end1 … start7, end7). */
function slotsPerDay(data: FormData): Slot[] {
  const days = [...new Set(data.getAll("day").map(Number))].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort();
  return days.map((d) => ({ weekday: d, startTime: str(data, `start${d}`), endTime: str(data, `end${d}`) }));
}

/**
 * Live classes › Batches › New batch (admin redesign 4.4): the course page's own service
 * (createBatchWithTeachers), with timings for each day. A new batch has no students, so no
 * seat is given here and the clash rule (rule 13) has nothing to check yet.
 */
export async function newBatchAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  const { actor } = await spaceContext(uni);
  return attempt(async () => {
    const batch = await createBatchWithTeachers(actor, {
      courseId: str(data, "courseId"),
      name: str(data, "name"),
      startDate: str(data, "startDate"),
      endDate: str(data, "endDate"),
      seatLimit: num(data, "seatLimit"),
      meetingUrl: str(data, "meetingUrl") || null,
      slots: slotsPerDay(data),
      teacherIds: data.getAll("faculty").map(String).filter(Boolean),
      newTeachers: [{ name: str(data, "newTeacherName"), email: str(data, "newTeacherEmail") }],
      teachMyself: str(data, "teachMyself") === "on",
      approvalRequired: str(data, "approvalRequired") === "on",
    });
    revalidatePath(`/${uni}/admin`, "layout");
    return `${batch.name} is ready. Students can ask for a seat once the course is published.`;
  });
}
