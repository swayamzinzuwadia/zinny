/**
 * The activity log says what happened in words. An action with no label falls back to its
 * code turned into words ("Course move"), which reads like a fault. The course actions added
 * with the Courses page (duplicate, change department, delete) each get a sentence.
 */
import { describe, expect, it } from "vitest";
import { activityLabel } from "@/modules/reports-board/activity";

describe("activity log labels for course actions", () => {
  it.each([
    ["course.create", "Created a course"],
    ["course.update", "Changed a course"],
    ["course.duplicate", "Duplicated a course"],
    ["course.move", "Moved a course to another department"],
    ["course.delete", "Deleted a course"],
  ])("%s reads as %s", (action, label) => {
    expect(activityLabel(action)).toBe(label);
  });

  it("still turns an unknown action into words", () => {
    expect(activityLabel("course.add_lesson")).toBe("Course add lesson");
  });
});
