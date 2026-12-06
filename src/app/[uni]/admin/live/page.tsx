import { Card, Empty, PageHeader } from "@/components/ui";
import { TodayBoard } from "@/components/today-board";
import { reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { dashboard } from "@/server/services/dashboard";
import { hrefs } from "@/server/site/context";
import { TodayPanel } from "@/modules/live-classes/components/today-panel";
import { todaysClasses } from "@/modules/live-classes/overview";
import { cancelClassAction, moveClassAction } from "../daily-actions";

export const metadata = { title: "Today" };

/**
 * Live classes › Today: today's classes across every batch in reach, so the area has its own
 * home from the start (admin redesign, part 5). Part 6 builds the full page here (the board's
 * "now" summary, Right now, Later today, Needs attention); until then it shows today's board
 * and the classes with their registers, as Home does.
 */
export default async function LiveToday({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university } = await spaceContext(uni);
  const base = (await hrefs(uni)).app("/admin");
  const sees = reach(actor, "attendance.view", university.id);
  const [data, today] = await Promise.all([dashboard(actor), sees.all || sees.departmentIds.size > 0 || sees.batchIds.size > 0 ? todaysClasses(actor) : Promise.resolve(null)]);
  return (
    <div className="max-w-standard">
      <PageHeader title="Today" subtitle="Every class today across the batches you can see." />
      <div className="space-y-8">
        <TodayBoard data={data} base={base} />
        {today && today.classes.length > 0 ? (
          <Card>
            <TodayPanel uni={uni} actor={actor} classes={today.classes} today={today.today} tz={today.tz} cancelAction={cancelClassAction} moveAction={moveClassAction} bare />
          </Card>
        ) : (
          <Empty title="No classes today">Classes show here on the days your batches meet.</Empty>
        )}
      </div>
    </div>
  );
}
