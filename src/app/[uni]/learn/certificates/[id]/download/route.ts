import { spaceContext } from "@/server/context";
import { AppError } from "@/server/errors";
import { certificatePdf } from "@/modules/certificates/service";
import { certificatePdfResponse } from "@/modules/certificates/pdf-response";

export const dynamic = "force-dynamic";

/** A learner's download of their own certificate: the PDF itself, drawn again if the stored file went missing. */
export async function GET(_req: Request, { params }: { params: Promise<{ uni: string; id: string }> }) {
  const { uni, id } = await params;
  const { actor } = await spaceContext(uni);
  try {
    return certificatePdfResponse(await certificatePdf(actor, id));
  } catch (e) {
    if (e instanceof AppError) return new Response(e.message, { status: e.status });
    throw e;
  }
}
