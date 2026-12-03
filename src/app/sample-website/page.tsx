import { cookies } from "next/headers";
import { ButtonLink, Card, Notice } from "@/components/ui";
import { SAMPLE_COOKIE, SampleApiError, priceOf, sampleCourses, visitorFrom, type SampleCourse } from "@/modules/connect/sample-website";
import { currentSampleConfig, sampleInstitute } from "@/modules/connect/sample-site-server";
import { SiteHeader, NotConnected, inr } from "@/modules/connect/components/sample-site/parts";
import { goToClassesAction } from "./actions";

export const dynamic = "force-dynamic";

const CLASSES_ERRORS: Record<string, string> = {
  "signed-out": "Sign up for a course first. Your classes open from this website once you have enrolled.",
  "test-key": "The sample website is connected with a test key, so Zinny saved nothing and the sign-in link opens nothing. Connect it with a live key to open the classes.",
  student_not_found: "Zinny doesn't know you yet. Sign up for a course first.",
  student_left: "The institute has marked you as left, so your classes can't be opened from here. Talk to the institute.",
  rate_limited: "Too many people are opening their classes at once. Try again in a minute.",
};

export default async function SampleWebsite({ searchParams }: { searchParams: Promise<{ classes?: string }> }) {
  const { classes } = await searchParams;
  const cfg = await currentSampleConfig();
  if (!cfg) return <NotConnected />;

  let list: SampleCourse[] = [];
  let failed: string | null = null;
  const [institute] = await Promise.all([
    sampleInstitute(cfg),
    sampleCourses(cfg).then(
      (l) => (list = l),
      (e) => (failed = e instanceof SampleApiError ? e.message : "Zinny didn't answer."),
    ),
  ]);
  const signedIn = !!visitorFrom(cfg, (await cookies()).get(SAMPLE_COOKIE)?.value);
  const onSale = list.filter((c) => c.batches.length > 0);
  const name = institute ?? "Our institute";

  return (
    <>
      <SiteHeader name={name} signedIn={signedIn} goToClasses={goToClassesAction} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 sm:px-6">
        <section className="py-10 sm:py-14">
          <p className="text-[13px] font-medium text-brand">Admissions open</p>
          <h1 className="mt-2 max-w-[40rem] text-[clamp(2rem,5.5vw,3.1rem)] leading-[1.08] font-medium tracking-[-0.02em]">Learn with {name}</h1>
          <p className="mt-3 max-w-[36rem] text-[16px] text-muted">Pick a course and a batch that fits your week, sign up and pay online. Your seat and your student ID are ready as soon as you have paid.</p>
        </section>

        {classes && CLASSES_ERRORS[classes] !== undefined && (
          <div className="mb-6">
            <Notice tone="warn">{CLASSES_ERRORS[classes]}</Notice>
          </div>
        )}
        {classes && CLASSES_ERRORS[classes] === undefined && (
          <div className="mb-6">
            <Notice tone="warn">We couldn&apos;t open your classes just now. Please try again in a minute.</Notice>
          </div>
        )}

        {failed ? (
          <Notice tone="danger">The course list couldn&apos;t be loaded from Zinny: {failed}</Notice>
        ) : onSale.length === 0 ? (
          <Notice tone="neutral">No course has a batch open for new students right now. Check again soon.</Notice>
        ) : (
          <section aria-labelledby="courses">
            <h2 id="courses" className="mb-5 text-[clamp(1.5rem,3.5vw,2rem)] font-medium">Our courses</h2>
            <ul className="grid gap-5 md:grid-cols-2">
              {onSale.map((c) => {
                const p = priceOf(c);
                return (
                  <li key={c.id}>
                    <Card className="flex h-full flex-col">
                      <h3 className="text-[18px] font-medium">{c.title}</h3>
                      {c.description && <p className="mt-1.5 line-clamp-3 text-[14px] text-muted">{c.description}</p>}
                      <p className="mt-3 text-[15px]">
                        <span className="tabular font-medium">{inr(p.total)}</span>
                        {p.tax > 0 && <span className="text-[13px] text-muted"> including {c.tax_percent}% GST</span>}
                      </p>
                      <ul className="mt-4 flex flex-1 flex-col gap-2 border-t border-line pt-4">
                        {c.batches.map((b) => (
                          <li key={b.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                            <div className="min-w-0">
                              <p className="text-[14px] font-medium">{b.name}</p>
                              <p className="text-[13px] text-muted">
                                {b.timings || "Timings to be announced"} · starts {fmtDate(b.starts_on)} · {b.seats_left > 0 ? `${b.seats_left} ${b.seats_left === 1 ? "seat" : "seats"} left` : "Full, join the waiting list"}
                              </p>
                            </div>
                            <ButtonLink href={`/sample-website/enrol?course=${encodeURIComponent(c.id)}&batch=${encodeURIComponent(b.id)}`} size="sm" variant={b.seats_left > 0 ? "primary" : "secondary"} icon="forward">
                              Enrol in {b.name}
                            </ButtonLink>
                          </li>
                        ))}
                      </ul>
                    </Card>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </main>
      <footer className="border-t border-line px-4 py-6 text-center text-[12.5px] text-muted">
        {name} · Course list, fees and seats come live from Zinny (GET /api/v1/courses).
      </footer>
    </>
  );
}

function fmtDate(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
