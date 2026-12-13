import { EnrolmentRequests } from "@/components/enrolment-requests";
import { Sheet, SheetBody } from "@/components/sheet";
import { SwitchRequests } from "@/components/switch-requests";
import { ButtonLink, Card, Empty, Notice, PageHeader, Tabs } from "@/components/ui";
import type { SlotContext } from "@/contracts/module";
import { reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { listEnrolmentRequests, listSwitchRequests } from "@/server/services/enrolment";
import { hrefs } from "@/server/site/context";
import { JoinCodeShare } from "@/modules/identity/components/join-code";
import { canAdmit, getJoinSettings } from "@/modules/identity/joining";
import { decideEnrolmentAction } from "../../actions";
import { queuesFor } from "./queues";

export const metadata = { title: "Admissions" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * People › Admissions (admin redesign 4.5): one inbox for every way a student arrives, a queue
 * each with its count. Paid, no seat yet (connect), Asked to join (identity) and Enquiries
 * (website-builder) come through the admissionsQueues slot; core keeps Asked for a seat and Asked
 * to switch batch. Each queue keeps its own actions and its own permission checks. "Share joining
 * code" opens the same sheet as Settings › Sign-in and joining (4.13).
 */
export default async function AdmissionsPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const here = await hrefs(uni);
  const base = here.app("/admin");
  const ctx: SlotContext = { uni, href: here.app, actor, university };
  const queues = await queuesFor(ctx);

  if (queues.length === 0) {
    return (
      <>
        <PageHeader title="Admissions" />
        <Empty title="You don't have access to admissions">Institute Admins and Heads of Department answer the people asking to join. Ask your Institute Admin if you need this.</Empty>
      </>
    );
  }

  const asked = one(sp.queue);
  const current = queues.find((q) => q.key === asked) ?? queues.find((q) => q.count > 0) ?? queues[0];
  const total = queues.reduce((n, q) => n + q.count, 0);
  const shares = canAdmit(actor);
  const joining = shares && one(sp.sheet) === "share-code" ? await getJoinSettings(actor).catch(() => null) : null;
  const page = `${base}/users/admissions`;
  const done = typeof sp.done === "string" && current.key === "seat" ? sp.done.slice(0, 300) : null;

  let body: React.ReactNode;
  if (current.module) {
    const Queue = current.module.component;
    body = await Queue({ ...ctx, searchParams: sp });
  } else if (current.key === "seat") {
    const requests = await listEnrolmentRequests(actor);
    body =
      requests.length === 0 ? (
        <p className="text-body text-muted">Nobody is asking for a seat. Students who ask for a seat in a batch that needs approval wait here.</p>
      ) : (
        <Card>
          <EnrolmentRequests requests={requests} uni={uni} action={decideEnrolmentAction} back={`${page}?queue=seat`} />
        </Card>
      );
  } else {
    const requests = await listSwitchRequests(actor);
    body = (
      <>
        {requests.length === 0 && <p className="mb-4 text-body text-muted">Nobody is asking to switch batch. Students who ask to move to another batch of their course wait here.</p>}
        <SwitchRequests uni={uni} requests={requests} bare />
      </>
    );
  }

  const admits = reach(actor, "user.admit", university.id);
  return (
    <>
      <PageHeader
        title="Admissions"
        facts={[total === 0 ? "Nobody is waiting" : `${total} waiting`, admits.all ? "Every way a student arrives" : "Your department"]}
        actions={
          shares ? (
            <ButtonLink href={`${page}?${new URLSearchParams({ queue: current.key, sheet: "share-code" })}`} variant="secondary" icon="send">
              Share joining code
            </ButtonLink>
          ) : undefined
        }
        tabs={<Tabs label="Admission queues" active={current.key} tabs={queues.map((q) => ({ key: q.key, label: q.label, href: `${page}?queue=${q.key}`, count: q.count }))} />}
      />
      {done && (
        <div className="mb-4">
          <Notice>{done}</Notice>
        </div>
      )}
      <section aria-label={current.label} className="max-w-standard">
        {body}
      </section>
      {shares && (
        <Sheet id="share-code" title="Share your joining code" size="simple" description="Students use the code or the link to ask to join. You decide here, under Asked to join.">
          <SheetBody>{joining ? <JoinCodeShare settings={joining} institute={university.name} posterHref={here.app("/join-poster")} /> : <p className="text-body text-muted">The joining code couldn&apos;t load. Try again.</p>}</SheetBody>
        </Sheet>
      )}
    </>
  );
}
