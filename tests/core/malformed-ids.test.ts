/**
 * An id that isn't an id (a mistyped or cut-off link) is a record that doesn't exist: the
 * person gets "not found", never a server error. One rule in `withTenant` covers every
 * service, whichever module it is in.
 */
import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb } from "@/db/client";
import { batches } from "@/db/schema";
import { paperFor, startAttempt } from "@/modules/assessments/attempts";
import { certificateDownloadUrl } from "@/modules/certificates/service/certificates";
import { withTenant } from "@/server/core";
import { NotFoundError } from "@/server/errors";
import { setupCourse } from "../fixtures";

afterAll(closeDb);

describe("an id that isn't an id", () => {
  it("is not found, in any service", async () => {
    const w = await setupCourse({ name: "Malformed Ids U" });
    const student = await w.student("Mina Mistyped");
    await expect(paperFor(student, "not-an-id")).rejects.toBeInstanceOf(NotFoundError);
    await expect(startAttempt(student, "12345")).rejects.toBeInstanceOf(NotFoundError);
    await expect(certificateDownloadUrl(student, "abc")).rejects.toBeInstanceOf(NotFoundError);
    await expect(withTenant(w.admin, (tx) => tx.select().from(batches).where(eq(batches.id, "nope")))).rejects.toBeInstanceOf(NotFoundError);
  });

  it("leaves every other database error as it is", async () => {
    const w = await setupCourse({ name: "Malformed Ids Other U" });
    const { sql } = await import("drizzle-orm");
    const failure = await withTenant(w.admin, (tx) => tx.execute(sql`select 1 / 0`)).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(NotFoundError);
  });
});
