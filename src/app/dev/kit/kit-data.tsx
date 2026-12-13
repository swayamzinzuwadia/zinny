import { formatMoney } from "@/components/format";
import { Badge } from "@/components/ui";

/*
 * The kit page's made-up records: batches for the list, and a batch's history for the
 * timeline. Plain module, so the server pages of the kit can read it too.
 */

export type BatchState = "upcoming" | "running" | "full" | "closed" | "ended";
export type Batch = { id: string; name: string; course: string; department: string; teacher: string; students: number; seats: number; fee: number; status: BatchState; starts: string };

export const COURSES = [
  ["Data Analytics", "Computer Science"],
  ["Machine Learning Foundations", "Computer Science"],
  ["Python Basics", "Computer Science"],
  ["Digital Marketing", "Commerce"],
  ["Financial Accounting", "Commerce"],
  ["Spoken English", "Languages"],
] as const;
const NAMES = ["Weekday morning", "Weekday evening", "Weekend", "Fast track", "Saturday intensive", "Online, evenings", "Summer camp"];
export const TEACHERS = ["Farah Faculty", "Vikram Visiting", "Hema Head", "Kabir Mehta", "Riya Sharma", "Neha Iyer"];
const STATES: BatchState[] = ["running", "upcoming", "running", "full", "closed", "ended", "running"];

export const BATCHES: Batch[] = Array.from({ length: 42 }, (_, i) => {
  const [course, department] = COURSES[i % COURSES.length];
  const seats = [15, 20, 30, 12, 40][i % 5];
  const status = STATES[(i * 3) % STATES.length];
  const students = status === "full" ? seats : status === "upcoming" ? (i * 7) % (seats - 4) : Math.min(seats, ((i * 11) % seats) + 3);
  const month = ((i * 5) % 12) + 1;
  return {
    id: `b${String(i + 1).padStart(2, "0")}`,
    name: NAMES[i % NAMES.length],
    course,
    department,
    teacher: TEACHERS[(i * 5) % TEACHERS.length],
    students,
    seats,
    fee: [12_000_00, 18_500_00, 0, 9_999_50, 24_000_00, 6_500_00][i % 6],
    status,
    starts: `${i % 3 === 0 ? 2027 : 2026}-${String(month).padStart(2, "0")}-${String(((i * 3) % 27) + 1).padStart(2, "0")}`,
  };
});

export const NOW = new Date("2026-12-05T10:30:00+05:30");
export const HISTORY = [
  { id: "h1", actor: "Asha Admin", action: "changed the fee", at: new Date(NOW.getTime() - 2 * 3_600_000), before: formatMoney(10_000_00), after: formatMoney(12_000_00), tone: "brand" as const },
  { id: "h2", actor: "Farah Faculty", action: "moved Monday's class to Tuesday", at: new Date(NOW.getTime() - 26 * 3_600_000), detail: "Only for 8 Dec: the hall is booked." },
  { id: "h3", actor: "Sid Support", action: "added 3 seats", at: new Date(NOW.getTime() - 3 * 86_400_000), before: "12 seats", after: "15 seats", tag: <Badge tone="gold">In support mode</Badge> },
  { id: "h4", actor: "Zinny system", action: "refused a seat that clashed with another class", at: new Date(NOW.getTime() - 9 * 86_400_000), tone: "danger" as const },
];

