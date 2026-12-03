import { cookies } from "next/headers";
import { ActionLink, Card, Notice } from "@/components/ui";
import { SAMPLE_COOKIE, SampleApiError, priceOf, sampleCourses, visitorFrom, type SampleCourse } from "@/modules/connect/sample-website";
import { currentSampleConfig, sampleInstitute } from "@/modules/connect/sample-site-server";
import { NotConnected, SiteHeader, inr } from "@/modules/connect/components/sample-site/parts";
import { EnrolForm } from "@/modules/connect/components/sample-site/enrol-form";
import { enrolAction, goToClassesAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function Enrol({ searchParams }: { searchParams: Promise<{ course?: string; batch?: string }> }) {
  const q = await searchParams;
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
  const course = list.find((c) => c.id === q.course);
  const batch = course?.batches.find((b) => b.id === q.batch);
  const name = institute ?? "Our institute";

  return (
    <>
      <SiteHeader name={name} signedIn={signedIn} goToClasses={goToClassesAction} />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-6 pb-16 sm:px-6">
        <ActionLink href="/sample-website" icon="back">
          All courses
        </ActionLink>
        {failed ? (
          <div className="mt-6">
            <Notice tone="danger">The course couldn&apos;t be loaded from Zinny: {failed}</Notice>
          </div>
        ) : !course || !batch ? (
          <div className="mt-6">
            <Notice tone="warn">That batch is no longer open for new students. Go back to all courses and pick another.</Notice>
          </div>
        ) : (
          <>
            <h1 className="mt-4 text-[clamp(1.8rem,5vw,2.6rem)] leading-[1.1] font-medium tracking-[-0.02em]">Enrol in {course.title}</h1>
            <p className="mt-2 text-[15px] text-muted">
              {batch.name} batch · {batch.timings || "Timings to be announced"}
            </p>
            <Card className="mt-6">
              <EnrolForm
                action={enrolAction}
                goToClasses={goToClassesAction}
                courseId={course.id}
                batchId={batch.id}
                courseName={`${course.title}, ${batch.name}`}
                total={inr(priceOf(course).total)}
                taxNote={priceOf(course).tax > 0 ? `including ${course.tax_percent}% GST` : null}
                testKey={cfg.mode === "test"}
              />
            </Card>
          </>
        )}
      </main>
    </>
  );
}
