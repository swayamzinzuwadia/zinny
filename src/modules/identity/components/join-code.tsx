import { ActionLink } from "@/components/ui";
import { joinLink, joinMessage, whatsAppShareHref } from "../share";
import type { JoinSettings } from "../joining";
import { ShareJoinCode } from "./share-join-code";

/**
 * The institute's joining code and its link, with the buttons that share them and the poster.
 * One body for Settings › Sign-in and joining and Admissions' "Share joining code" sheet (4.13).
 */
export function JoinCodeShare({ settings, institute, posterHref }: { settings: JoinSettings; institute: string; posterHref: string }) {
  const link = joinLink(settings.code);
  const message = joinMessage(institute, link, settings.code);
  return (
    <div className="space-y-3 text-body">
      <div className="tabular text-title font-semibold tracking-widest text-brand-strong">{settings.code}</div>
      <p className="text-muted">Students enter it when they sign up, or later under Join an institute. Share this link too:</p>
      <p className="break-all text-ink">{link}</p>
      <ShareJoinCode code={settings.code} link={link} message={message} whatsApp={whatsAppShareHref(message)} />
      <ActionLink href={posterHref} icon="print">
        Print a poster with a QR code
      </ActionLink>
      <p className="text-meta text-muted">
        {settings.mode === "approval" ? "Each student waits in Admissions until someone accepts them." : "Students with the code join straight away."}
      </p>
    </div>
  );
}
