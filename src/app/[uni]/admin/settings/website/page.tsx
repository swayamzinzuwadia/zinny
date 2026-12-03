import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/forms";
import { ActionIcon, Badge, ButtonLink, Card, cx } from "@/components/ui";
import { can } from "@/server/authz/engine";
import { appUrl } from "@/server/auth/config";
import { spaceContext } from "@/server/context";
import { Board } from "@/modules/connect/components/board";
import { CourseChoice } from "@/modules/connect/components/course-choice";
import { CopyButton, KeyMaker } from "@/modules/connect/components/key-maker";
import { ListItem, Unfold } from "@/modules/connect/components/motion";
import { ago, sentenceCase } from "@/modules/connect/lib/time";
import { connectionOverview } from "@/modules/connect/overview";
import { chooseAction, makeKeyAction, revokeKeyAction } from "./actions";

export const metadata = { title: "Website connection" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const BUTTON_CODE = `<a href="/go-to-my-classes.php" class="button">Go to my classes</a>`;

/** A numbered step, or a tick once it is done. Gold when it is the one waiting for a person. */
function Step({ n, title, done, attention, children }: { n: number; title: string; done: boolean; attention?: boolean; children: React.ReactNode }) {
  return (
    <div className={cx("flex min-w-0 flex-col rounded-2xl border p-5", attention ? "border-gold/50 bg-gold-soft" : "border-line bg-surface")}>
      <div className="mb-2 flex items-center gap-2.5">
        <span
          aria-hidden
          className={cx(
            "inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold",
            done ? "bg-brand text-canvas" : attention ? "bg-gold text-brand-deep" : "border border-line text-muted",
          )}
        >
          {done ? <ActionIcon name="check" className="size-3.5" /> : n}
        </span>
        <h2 className="text-[16px] font-medium">{title}</h2>
        <span className="sr-only">{done ? "Done" : "To do"}</span>
      </div>
      {children}
    </div>
  );
}

export default async function WebsiteConnectionPage({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university } = await spaceContext(uni);
  if (!can(actor, "connection.manage", { universityId: university.id })) notFound();
  const o = await connectionOverview(actor);
  const tz = university.timezone;
  const base = `/${uni}/admin`;

  const toMatch = o.courses.filter((c) => c.choice === "new").length;
  const heardLately = !!o.lastHeard && Date.now() - o.lastHeard.getTime() < 7 * 86_400_000;
  const title = !o.liveKey ? "Your website isn't connected yet" : !o.lastHeard ? "Zinny is ready to hear from your website" : heardLately ? "Your website is talking to Zinny" : "Your website has gone quiet";
  const needsLook = !o.liveKey || o.failed > 0 || (!!o.lastHeard && !heardLately);

  return (
    <div className="space-y-6">
      <Board title={title}>
        {/* The line between the two: the dot travels while calls are arriving, and sits still in gold when someone should look. */}
        <div className="flex items-center gap-0" aria-hidden>
          <span className="shrink-0 rounded-full border border-canvas/35 px-4 py-2 text-[14px]">Your website</span>
          <span className="relative mx-1 h-px min-w-16 flex-1 border-t border-dashed border-canvas/40 sm:min-w-56">
            {o.liveKey && (
              <span
                className={cx("absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full", needsLook ? "bg-gold" : "conn-dot bg-canvas")}
                style={needsLook ? { left: "50%" } : undefined}
              />
            )}
          </span>
          <span className="shrink-0 rounded-full bg-brand px-4 py-2 text-[14px] font-medium">zinny</span>
        </div>
        <ul className="mt-5 flex flex-wrap gap-x-10 gap-y-1.5 text-[14.5px] text-canvas/85">
          <li>{o.lastHeard ? `Last heard ${ago(o.lastHeard, tz)}` : "Nothing heard yet"}</li>
          <li>
            {plural(o.signUpsThisMonth, "sign-up", "sign-ups")} and {plural(o.ordersThisMonth, "order", "orders")} this month
          </li>
          <li className={o.failed > 0 ? "text-gold" : undefined}>{o.failed > 0 ? `${plural(o.failed, "call was", "calls were")} refused in the last 30 days` : "Nothing failed"}</li>
        </ul>
      </Board>

      <div className="grid gap-4 lg:grid-cols-3">
        <Step n={1} title="Key" done={!!o.liveKey} attention={!o.liveKey}>
          <p className="mb-4 flex-1 text-[14px] text-muted">
            Your website&apos;s password for Zinny.{" "}
            {o.liveKey ? `Live key ${o.liveKey.prefix}…, made ${ago(o.liveKey.createdAt, tz)}.` : "Make one, then paste it into your website's settings."}
          </p>
          <div>
            <ButtonLink href="#keys" variant={o.liveKey ? "secondary" : "primary"} icon="key">
              {o.liveKey ? "Make a new key" : "Make a key"}
            </ButtonLink>
          </div>
        </Step>
        <Step n={2} title="Courses" done={o.courses.length > 0 && toMatch === 0} attention={toMatch > 0}>
          <p className="mb-4 flex-1 text-[14px] text-muted">
            Tell Zinny which batch each course on your website fills.{" "}
            {o.courses.length === 0 ? "Courses appear here the first time someone buys one." : toMatch > 0 ? `${toMatch} ${toMatch === 1 ? "is" : "are"} new.` : "Every course has its choice."}
          </p>
          {o.courses.length > 0 && (
            <div>
              <ButtonLink href="#courses" variant={toMatch > 0 ? "primary" : "secondary"} icon={toMatch > 0 ? "move" : "view"}>
                {toMatch > 0 ? `Match ${plural(toMatch, "course", "courses")}` : "See the courses"}
              </ButtonLink>
            </div>
          )}
        </Step>
        <Step n={3} title="Button" done={!!o.lastLink}>
          <p className="mb-4 flex-1 text-[14px] text-muted">
            {o.lastLink ? `Go to my classes is on your website and was last used ${ago(o.lastLink, tz)}.` : "Add Go to my classes to your website, so students open their classes without a second password."}
          </p>
          <div className="flex flex-wrap gap-2">
            <CopyButton text={BUTTON_CODE} label="Copy the button code" />
          </div>
        </Step>
      </div>

      <Card id="courses" className="scroll-mt-6 p-6">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h2 className="text-[18px] font-medium">Courses on your website</h2>
          <p className="text-[14px] text-muted">They appear here by themselves the first time someone buys one.</p>
        </div>
        {o.courses.length === 0 ? (
          <p className="py-6 text-[14px] text-muted">No course yet. When your website sends its first order, the course it names shows up here.</p>
        ) : (
          <ul className="divide-y divide-line">
            {o.courses.map((c) => (
              <ListItem key={c.id} id={`course-${c.id}`}>
                <li className="grid items-center gap-x-6 gap-y-2 py-4 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.1fr)]">
                  <div className="min-w-0">
                    <div className="truncate text-[15px] font-medium">{c.name}</div>
                    <div className={cx("text-[13.5px]", c.choice === "new" ? "text-gold-strong" : "text-muted")}>
                      {c.choice === "new" ? `New. First order ${c.firstOrderAt ? ago(c.firstOrderAt, tz) : "just now"}.` : plural(c.orderCount, "order", "orders")}
                    </div>
                  </div>
                  <ActionIcon name="forward" className="hidden size-4 text-muted sm:block" />
                  <CourseChoice uni={uni} courseId={c.id} name={c.name} value={c.choice === "batch" ? (c.batch?.id ?? "") : c.choice === "ask" ? "ask" : ""} batches={o.batches} action={chooseAction} />
                </li>
              </ListItem>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-6">
        <h2 className="mb-2 text-[18px] font-medium">Heard from your website</h2>
        {o.heard.length === 0 ? (
          <p className="py-6 text-[14px] text-muted">Nothing yet. Each student and order your website sends is written here as a sentence.</p>
        ) : (
          <ul className="divide-y divide-line">
            {o.heard.map((h) => (
              <li key={h.id} className="grid gap-x-6 gap-y-0.5 py-3.5 text-[14.5px] sm:grid-cols-[150px_minmax(0,1fr)]">
                <span className="text-muted">{sentenceCase(ago(h.at, tz))}</span>
                <span className={h.ok ? undefined : "text-gold-strong"}>{h.sentence}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-[13px] text-muted">
          Students who are waiting for a seat are in{" "}
          <Link href={`${base}/arrivals`} className="underline underline-offset-2">
            Arrivals
          </Link>
          . Sentences are kept for 90 days.
        </p>
      </Card>

      <Card id="keys" className="scroll-mt-6 p-6">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h2 className="text-[18px] font-medium">Keys</h2>
          <p className="text-[14px] text-muted">A key is shown once, when you make it. Zinny keeps only its first letters.</p>
        </div>
        <KeyMaker uni={uni} action={makeKeyAction} />
        {o.keys.length > 0 && (
          <ul className="mt-6 divide-y divide-line border-t border-line">
            {o.keys.map((k) => (
              <ListItem key={k.id} id={`key-${k.id}`}>
                <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[14.5px] font-medium">
                      {k.name}
                      <Badge tone={k.mode === "live" ? "brand" : "neutral"}>{k.mode === "live" ? "Live" : "Test"}</Badge>
                    </div>
                    <div className="text-[13px] text-muted">
                      <span className="tabular">{k.prefix}…</span> · made {ago(k.createdAt, tz)} · {k.lastUsedAt ? `last used ${ago(k.lastUsedAt, tz)}` : "never used"}
                    </div>
                  </div>
                  <ActionForm action={revokeKeyAction} confirm={`Revoke the key "${k.name}"? A website still using it will be refused straight away.`}>
                    <input type="hidden" name="uni" value={uni} />
                    <input type="hidden" name="keyId" value={k.id} />
                    <SubmitButton variant="quiet" size="sm" pendingText="Revoking…">
                      Revoke key
                    </SubmitButton>
                  </ActionForm>
                </li>
              </ListItem>
            ))}
          </ul>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <Unfold label="See how to add the button" icon="view" closeLabel="Hide the steps">
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-[14px] text-muted">
              <li>
                Put this where a signed-in student will see it: <code className="rounded bg-canvas px-1.5 py-0.5 text-[13px] text-ink">{BUTTON_CODE}</code>
              </li>
              <li>
                Make the page it points to on your own website. It asks Zinny for a one-time link with your key (<code className="rounded bg-canvas px-1.5 py-0.5 text-[13px] text-ink">POST {appUrl()}/api/v1/students/&#123;ref&#125;/sign-in-link</code>) and sends the student&apos;s browser to it.
              </li>
              <li>The link works once, for a minute. Ask for it only when the student presses the button, and never show it on a page.</li>
            </ol>
          </Unfold>
        </div>
      </Card>
    </div>
  );
}
