/**
 * The response the two certificate download routes (learner and staff) send: the PDF itself,
 * as an attachment named after the course and the student, never cached by shared caches.
 */
export function certificatePdfResponse(file: { bytes: Uint8Array; fileName: string }): Response {
  const name = file.fileName.replace(/["\\\r\n]/g, "").replace(/[^\x20-\x7e]/g, "_") || "Certificate.pdf";
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "content-type": "application/pdf",
      "content-length": String(file.bytes.length),
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
