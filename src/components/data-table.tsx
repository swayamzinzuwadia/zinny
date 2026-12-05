import type { CSSProperties, ReactNode } from "react";
import { ActionButton, BulkBar, RowCheck, RowLink, SelectAll, SelectionScope, SortLink, TableFrame, type BulkAction, type SortDir } from "./data-table-client";
import { Menu, type MenuAction, type MenuEntry } from "./menu";
import { Morph, MoveItem } from "./motion-client";
import { Empty, cx } from "./ui";
import "./data-table.css";

export type { BulkAction, SortDir } from "./data-table-client";

/*
 * DataTable (section 6.9 of docs/v2/admin-redesign.md): the one table for lists. Rendered on
 * the server, with small browser parts inside (./data-table-client).
 *
 * - Columns `{ key, header, align, width?, priority, sortable?, render }`. Priority 3 hides
 *   below 840 px of table, priority 2 below 640 px (a table's priority 1 and 2 columns must
 *   fit 640 px), so the content column never scrolls sideways.
 * - A sticky 40 px head on the sunken band; 48 px rows, vertically centred (40 px compact, 52
 *   on touch screens); numbers on the right in tabular figures; long text truncates.
 * - `rowHref`: the first column's link stretches over the row (Enter opens it) and a faint
 *   chevron sits at the end. `rowMorph` shares a view-transition name with the record's page.
 * - `actions`: one quiet action, then More, always visible.
 * - `select`: a 44 px column of checkboxes and a bulk bar that slides up.
 * - Sorting lives in the address (`?sort=name&dir=desc`); filters and pages too (FilterBar,
 *   Pagination), and rows glide to their new places when they change.
 * - Below 768 px of screen, rows become blocks: the name, two key values and the status.
 * - `loading`: 8 placeholder rows after 160 ms; `empty`: what shows inside the card.
 */

export type Align = "left" | "right" | "center";

export type Column<Row> = {
  key: string;
  /** Meta 500 on the sunken band. It never wraps; long heads truncate with a tooltip. */
  header: string;
  /** "right" for numbers and money (tabular figures, and the head follows). */
  align?: Align;
  /**
   * The column's width: a number is pixels (given up only when the table is too narrow, so it
   * never overflows); text is any grid track ("2fr", "minmax(180px, 2fr)", "auto"). Columns
   * without one share what's left equally.
   */
  width?: number | string;
  /** 1 always shows; 3 hides below 840 px of table; 2 hides below 640 px. */
  priority: 1 | 2 | 3;
  /** Its head sorts the list by `key`, through the address. */
  sortable?: boolean;
  render: (row: Row) => ReactNode;
  /**
   * In the stacked blocks on phones: "status" sits beside the name, "value" is one of the two
   * key values under it, and `false` leaves it out. Unmarked, the first two priority 1 columns
   * after the name are the values.
   */
  stack?: "status" | "value" | false;
};

/** A row's actions: one quiet action, then the rest under More (destructive ones last, in red). */
export type RowActions = { primary?: MenuAction | null; more?: MenuEntry[] };

export type DataTableProps<Row> = {
  /** The table's name, read out: "Users". */
  label: string;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  /** The record's page: the first column's link, stretched over the row. */
  rowHref?: (row: Row) => string | null | undefined;
  /** The view-transition name its page's header shares: `morphName("person", id)`. */
  rowMorph?: (row: Row) => string | undefined;
  /** The row's name, for its checkbox and More menu: "Riya Sharma". */
  rowLabel?: (row: Row) => string;
  actions?: (row: Row) => RowActions | null | undefined;
  /** Checkboxes, and the bulk bar's actions (the ticked keys reach each action as `ids`). */
  select?: { actions: BulkAction[]; noun?: [string, string] };
  /** The sort the page applied, read from the address. */
  sort?: { key: string; dir: SortDir };
  /** The sort without any parameters in the address. */
  defaultSort?: { key: string; dir: SortDir };
  /** Address parameter names, when two lists share a page. */
  keys?: { sort?: string; dir?: string; page?: string };
  /** "compact" for monitors and logs: 40 px rows with meta text. */
  density?: "default" | "compact";
  /** Shown inside the card when there are no rows (6.10: what it is and the first action, or what didn't match and how to fix it). */
  empty?: ReactNode;
  /** 8 placeholder rows, after 160 ms. */
  loading?: boolean;
};

/** A number is the column's width, which it gives up only when the table is too narrow for it. */
const px = (w: number | string | undefined) => (w === undefined ? "minmax(0, 1fr)" : typeof w === "number" ? `minmax(0, ${w}px)` : w);
/** Priority 2 and 3 columns' tracks collapse to 0 when they hide, so nothing shifts (./data-table.css). */
const track = (priority: 1 | 2 | 3, w: number | string | undefined) => (priority === 1 ? px(w) : `var(--dt-hide-p${priority}, ${px(w)})`);
const at = (n: number | string): CSSProperties => ({ "--dt-col": n }) as CSSProperties;

function Chevron() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="m6 3.5 4.5 4.5L6 12.5" />
    </svg>
  );
}

/** Plain text truncates with a tooltip; anything else is left to the page. */
function cellContent(node: ReactNode): ReactNode {
  if (typeof node === "string" || typeof node === "number")
    return (
      <span className="min-w-0 truncate" title={String(node)}>
        {node}
      </span>
    );
  return node;
}

/** Which part of a phone's stacked block each column fills. */
function stacking<Row>(columns: Column<Row>[]): Map<string, string> {
  const map = new Map<string, string>();
  if (columns[0]) map.set(columns[0].key, "name");
  const status = columns.find((c, i) => i > 0 && c.stack === "status");
  if (status) map.set(status.key, "status");
  const marked = columns.filter((c, i) => i > 0 && c.stack === "value");
  const values = (marked.length ? marked : columns.filter((c, i) => i > 0 && c.priority === 1 && c.stack === undefined)).slice(0, 2);
  values.forEach((c, i) => map.set(c.key, i === 0 ? "v1" : "v2"));
  return map;
}

const SKELETON_ROWS = 8;
const BONES = ["62%", "48%", "70%", "40%", "56%", "66%"];

export function DataTable<Row>({
  label,
  columns,
  rows,
  rowKey,
  rowHref,
  rowMorph,
  rowLabel,
  actions,
  select,
  sort,
  defaultSort,
  keys,
  density = "default",
  empty,
  loading,
}: DataTableProps<Row>) {
  const addr = { sort: keys?.sort ?? "sort", dir: keys?.dir ?? "dir", page: keys?.page ?? "page" };
  const hasSelect = !!select;
  const hasActions = !!actions;
  const hasChevron = !!rowHref;
  const offset = hasSelect ? 1 : 0;
  const actionsCol = offset + columns.length + 1;
  const chevronCol = actionsCol + (hasActions ? 1 : 0);
  const tracks = [...(hasSelect ? ["2.75rem"] : []), ...columns.map((c) => track(c.priority, c.width)), ...(hasActions ? ["auto"] : []), ...(hasChevron ? ["1.75rem"] : [])];
  const stack = stacking(columns);
  const keysOnPage = loading ? [] : rows.map(rowKey);
  const nameOf = (row: Row) => rowLabel?.(row) ?? String(rowKey(row));

  const head = (
    <thead className="dt-head" role="rowgroup">
      <tr className="dt-row" role="row">
        {hasSelect && (
          <th role="columnheader" scope="col" className="dt-cell dt-check" style={at(1)}>
            <SelectAll label="Select every row on this page" />
          </th>
        )}
        {columns.map((c, i) => {
          const sorted = sort?.key === c.key;
          return (
            <th
              key={c.key}
              role="columnheader"
              scope="col"
              aria-sort={c.sortable ? (sorted ? (sort?.dir === "desc" ? "descending" : "ascending") : "none") : undefined}
              data-priority={c.priority}
              data-align={c.align}
              className="dt-cell text-meta font-medium text-muted"
              style={at(offset + i + 1)}
            >
              {c.sortable ? (
                <SortLink column={c.key} label={c.header} sort={sort} keys={addr} defaultSort={defaultSort} align={c.align} />
              ) : (
                <span className="min-w-0 truncate" title={c.header}>
                  {c.header}
                </span>
              )}
            </th>
          );
        })}
        {hasActions && (
          <th role="columnheader" scope="col" className="dt-cell dt-actions" style={at(actionsCol)}>
            <span className="sr-only">Actions</span>
          </th>
        )}
        {hasChevron && (
          <th role="columnheader" scope="col" className="dt-cell dt-chevron" style={at(chevronCol)}>
            <span className="sr-only">Open</span>
          </th>
        )}
      </tr>
    </thead>
  );

  let body: ReactNode;
  if (loading) {
    body = Array.from({ length: SKELETON_ROWS }, (_, r) => (
      <tr key={`bone-${r}`} className="dt-row page-skeleton" role="row" aria-hidden>
        {hasSelect && <td role="cell" className="dt-cell dt-check" data-stack="check" style={at(1)} />}
        {columns.map((c, i) => (
          <td key={c.key} role="cell" className="dt-cell" data-priority={c.priority} data-align={c.align} data-stack={stack.get(c.key)} style={at(offset + i + 1)}>
            <span className="dt-bone" style={{ width: BONES[(r + i) % BONES.length] }} />
          </td>
        ))}
        {hasActions && <td role="cell" className="dt-cell dt-actions" style={at(actionsCol)} />}
        {hasChevron && <td role="cell" className="dt-cell dt-chevron" style={at(chevronCol)} />}
      </tr>
    ));
  } else if (rows.length === 0) {
    body = (
      <tr className="dt-row" role="row">
        <td role="cell" className="dt-cell justify-center" data-stack="all" style={at("1 / -1")}>
          <div className="w-full">{empty ?? <Empty title="Nothing here yet" />}</div>
        </td>
      </tr>
    );
  } else {
    body = rows.map((row) => {
      const key = rowKey(row);
      const href = rowHref?.(row) ?? null;
      const morph = rowMorph?.(row);
      const name = nameOf(row);
      const acts = actions?.(row);
      return (
        <MoveItem key={key}>
          <tr className="dt-row" role="row" data-row="" data-key={key}>
            {hasSelect && (
              <td role="cell" className="dt-cell dt-check" data-stack="check" style={at(1)}>
                <RowCheck rowKey={key} label={`Select ${name}`} />
              </td>
            )}
            {columns.map((c, i) => {
              let content = cellContent(c.render(row));
              if (i === 0) {
                const own = <div className="flex min-w-0 flex-1 items-center gap-3">{content}</div>;
                const moving = morph ? <Morph name={morph}>{own}</Morph> : own;
                content = href ? <RowLink href={href}>{moving}</RowLink> : moving;
              }
              return (
                <td
                  key={c.key}
                  role="cell"
                  className={cx("dt-cell", i === 0 && "font-medium text-ink")}
                  data-priority={c.priority}
                  data-align={c.align}
                  data-stack={stack.get(c.key)}
                  data-label={c.header}
                  style={at(offset + i + 1)}
                >
                  {content}
                </td>
              );
            })}
            {hasActions && (
              <td role="cell" className="dt-cell dt-actions justify-end gap-1" data-stack="actions" style={at(actionsCol)}>
                {acts?.primary && <ActionButton action={acts.primary} />}
                {acts?.more && acts.more.length > 0 && <Menu items={acts.more} label={`More actions for ${name}`} />}
              </td>
            )}
            {hasChevron && (
              <td role="cell" className="dt-cell dt-chevron" style={at(chevronCol)}>
                {href && <Chevron />}
              </td>
            )}
          </tr>
        </MoveItem>
      );
    });
  }

  const table = (
    <table className="dt-table" role="table" aria-label={label} aria-rowcount={loading ? undefined : rows.length} style={{ gridTemplateColumns: tracks.join(" ") }}>
      {head}
      <tbody className="dt-body" role="rowgroup">
        {body}
      </tbody>
    </table>
  );

  return (
    <TableFrame label={label} density={density} className="dt rounded-card border border-line bg-surface text-body text-ink shadow-card">
      {hasSelect ? (
        <SelectionScope keys={keysOnPage}>
          {table}
          <BulkBar actions={select.actions} noun={select.noun ?? ["row", "rows"]} />
        </SelectionScope>
      ) : (
        table
      )}
    </TableFrame>
  );
}

/**
 * A row's title: the record's name (body 500, ink) and one meta line, with an optional avatar
 * or icon in front. The only cell allowed two lines.
 */
export function RowTitle({ title, meta, lead }: { title: ReactNode; meta?: ReactNode; lead?: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3">
      {lead}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-ink" title={typeof title === "string" ? title : undefined}>
          {title}
        </span>
        {meta && (
          <span className="block truncate text-meta font-normal text-muted" title={typeof meta === "string" ? meta : undefined}>
            {meta}
          </span>
        )}
      </span>
    </span>
  );
}
