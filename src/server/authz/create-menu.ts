/**
 * The top bar's Create menu (admin redesign 4.2): the things people start most, each shown
 * only to someone whose actions allow it, and each opening exactly what its button elsewhere
 * opens. The palette's actions are these same items (src/server/services/search.ts), so a
 * command and its button can never drift apart.
 *
 * Today's homes: the quick forms on Home open in place (`/admin?quick=<key>`, the same panel
 * as the board's buttons), the rest are pages or sheets in the address (New batch opens Live
 * classes › Batches with its sheet, Add a holiday Live classes › Changes and holidays with its
 * sheet, Set a link for one class Live classes › Today with its sheet). Items whose home arrives later (New listing as a sheet) join with that part, one line each.
 */
import type { Action } from "./roles";
import type { AreaCtx } from "./menu";

export type CreateItem = {
  key: string;
  label: string;
  /** Below the panel's root: "/users/import", or Home with its quick form open. */
  href: string;
  /** The area it belongs to, for the palette's detail line. */
  area: string;
  keywords?: string[];
  /** What it needs, read the way the page or form it opens checks it. */
  action: Action;
  needs?: (c: AreaCtx) => boolean;
};

/** The quick forms on Home that a Create item opens, by the `quick` parameter. */
export const QUICK_KEYS = ["student", "fee", "announce", "extra"] as const;
export type QuickKey = (typeof QUICK_KEYS)[number];
export const quickHref = (key: QuickKey) => `?quick=${key}`;

export const CREATE_ITEMS: readonly CreateItem[] = [
  { key: "student", label: "Add a student", href: quickHref("student"), area: "People", keywords: ["New student", "Admit", "Enrol"], action: "user.admit", needs: (c) => c.has("user.admit", "dept") },
  { key: "import", label: "Import students", href: "/users/import", area: "People", keywords: ["Bulk import", "CSV"], action: "user.import", needs: (c) => c.has("user.import", "all") },
  { key: "course", label: "New course", href: "/products/courses/new", area: "Courses", keywords: ["Create course", "Add course"], action: "course.create", needs: (c) => c.has("course.create", "dept") },
  { key: "batch", label: "New batch", href: "/live/batches?sheet=new-batch", area: "Live classes", keywords: ["Add a batch", "Create batch"], action: "batch.create", needs: (c) => c.has("batch.create", "dept") },
  { key: "extra", label: "Add an extra class", href: "/live?sheet=extra-class", area: "Live classes", keywords: ["Extra class", "Schedule a class"], action: "batch.update" },
  { key: "class-link", label: "Set a link for one class", href: "/live?sheet=class-link", area: "Live classes", keywords: ["Class link", "Meeting link", "Link for a class", "Google Meet", "Zoom"], action: "batch.update" },
  { key: "holiday", label: "Add a holiday", href: "/live/changes?sheet=add-holiday", area: "Live classes", keywords: ["Holiday", "Cancel classes for a day", "Day off"], action: "batch.update", needs: (c) => c.has("batch.update", "dept") },
  { key: "fee", label: "Record a payment", href: quickHref("fee"), area: "Finance", keywords: ["Fee payment", "Cash", "Receipt"], action: "finance.manage", needs: (c) => c.has("finance.manage", "all") },
  { key: "invoice", label: "Create an invoice", href: "/finance/invoices/new", area: "Finance", keywords: ["New invoice", "Bill"], action: "finance.manage", needs: (c) => c.has("finance.manage", "all") },
  { key: "announce", label: "Send an announcement", href: "/announcements?sheet=announce", area: "Home", keywords: ["Announcement", "Message students", "Notice"], action: "batch.teach" },
  { key: "staff", label: "Invite staff", href: "/users/staff?sheet=invite", area: "People", keywords: ["Invite", "Add teacher", "New staff"], action: "user.manage_roles", needs: (c) => c.has("user.manage_roles", "dept") },
];

/** The Create items this person may use, as links below the panel's root. */
export function createMenuFor(c: AreaCtx): { key: string; label: string; href: string; area: string; keywords?: string[] }[] {
  return CREATE_ITEMS.filter((i) => (i.needs ? i.needs(c) : c.has(i.action))).map(({ key, label, href, area, keywords }) => ({ key, label, href, area, keywords }));
}
