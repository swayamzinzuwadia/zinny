/** Institute documents: the last part joins the file in its own request (serverless hosts keep no shared disk). */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { storage } from "@/server/core";
import { PART_BYTES } from "@/modules/onboarding/lib/constants";
import { finishDocumentUpload, listDocuments, putDocumentPart, startDocumentUpload } from "@/modules/onboarding/services/documents";
import { tinyPdf, trialInstitute } from "./helpers";

let dir = "";
const before = process.env.STORAGE_DIR;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "zinny-onb-"));
  process.env.STORAGE_DIR = dir;
});
afterAll(async () => {
  if (before === undefined) delete process.env.STORAGE_DIR;
  else process.env.STORAGE_DIR = before;
  rmSync(dir, { recursive: true, force: true });
  await closeDb();
});

describe("uploading a document in parts", () => {
  it("a one-part file is finished by its part alone; the finish call that follows confirms it", async () => {
    const t = await trialInstitute();
    const body = tinyPdf("PAN");
    const started = await startDocumentUpload(t.admin, { kind: "pan", fileName: "PAN card.pdf", size: body.byteLength, contentType: "application/pdf" });
    expect(started.parts).toBe(1);

    const done = await putDocumentPart(t.admin, started.documentId, 0, body);
    expect(done).toMatchObject({ id: started.documentId, status: "pending", contentType: "application/pdf" });
    expect((await storage().get(done!.storageKey))?.body.equals(body)).toBe(true);
    expect((await listDocuments(t.admin)).map((d) => d.id)).toContain(started.documentId);

    // The browser's finish call may land on another instance, with no parts on its disk: it still succeeds.
    const again = await finishDocumentUpload(t.admin, started.documentId);
    expect(again).toMatchObject({ id: started.documentId, status: "pending" });
    // A part sent again after that is refused, as before.
    await expect(putDocumentPart(t.admin, started.documentId, 0, body)).rejects.toThrow(/already been uploaded/);
  });

  it("a file in several parts is joined when its last part arrives", async () => {
    const t = await trialInstitute();
    const body = Buffer.concat([tinyPdf("Deed"), Buffer.alloc(PART_BYTES, 32)]);
    const started = await startDocumentUpload(t.admin, { kind: "registration", fileName: "Deed.pdf", size: body.byteLength, contentType: "application/pdf" });
    expect(started.parts).toBe(2);
    expect(await putDocumentPart(t.admin, started.documentId, 0, body.subarray(0, PART_BYTES))).toBeNull();
    const done = await putDocumentPart(t.admin, started.documentId, 1, body.subarray(PART_BYTES));
    expect(done).toMatchObject({ id: started.documentId, status: "pending", sizeBytes: body.byteLength });
    expect((await storage().get(done!.storageKey))?.size).toBe(body.byteLength);
  });

  it("someone else can't finish another person's upload", async () => {
    const t = await trialInstitute();
    const other = await trialInstitute();
    const body = tinyPdf("PAN");
    const started = await startDocumentUpload(t.admin, { kind: "pan", fileName: "PAN card.pdf", size: body.byteLength, contentType: "application/pdf" });
    await putDocumentPart(t.admin, started.documentId, 0, body);
    // Another institute's admin can't even see it.
    await expect(finishDocumentUpload(other.admin, started.documentId)).rejects.toThrow(/not found/i);
  });
});
