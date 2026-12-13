import { permanentRedirect } from "next/navigation";
import { hrefs } from "@/server/site/context";

/** Invoice settings moved to Settings › Invoices and GST (admin redesign 4.15). Kept for at least two releases. */
export default async function OldInvoiceSettings({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  permanentRedirect((await hrefs(uni)).app("/admin/settings/invoices"));
}
