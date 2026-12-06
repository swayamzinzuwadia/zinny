import type { ReactNode } from "react";

/*
 * The shell's line icons: one per area (20 px on the rail, stroke 1.6) and one per page
 * (16 px in the page column, tabs and menus). Drawn on a 20 × 20 grid. An unknown name
 * draws a small dot, so a new page never breaks the menu.
 */
const PATHS: Record<string, ReactNode> = {
  home: <path d="M3.5 9 10 3.5 16.5 9v7.5h-4.5v-5H8v5H3.5z" />,
  live: (
    <>
      <rect x="2.5" y="5" width="10.5" height="10" rx="2" />
      <path d="m13 8.8 4.5-2.6v7.6L13 11.2" />
    </>
  ),
  people: <path d="M7.5 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2.5 17a5 5 0 0 1 10 0M13 3.8a3 3 0 0 1 0 5.4M15 12.5a5 5 0 0 1 2.5 4.5" />,
  team: <path d="M7.5 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2.5 17a5 5 0 0 1 10 0M13 3.8a3 3 0 0 1 0 5.4M15 12.5a5 5 0 0 1 2.5 4.5" />,
  courses: <path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H16v12H5.5A1.5 1.5 0 0 0 4 16.5zM4 16.5A1.5 1.5 0 0 0 5.5 18H16v-3M7.5 6.5h5" />,
  finance: <path d="M3 6h14v10H3zM3 9h14M13 12.5h1.5M6 3.5h8" />,
  store: <path d="M3 7.5 4.5 3h11L17 7.5M3 7.5h14M3 7.5a2.3 2.3 0 0 0 4.7 0 2.3 2.3 0 0 0 4.6 0 2.3 2.3 0 0 0 4.7 0M4.5 10v7h11v-7M8 17v-4h4v4" />,
  website: <path d="M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15ZM2.5 10h15M10 2.5c2 2.2 3 4.7 3 7.5s-1 5.3-3 7.5c-2-2.2-3-4.7-3-7.5s1-5.3 3-7.5Z" />,
  insights: <path d="M3 17h14M5.5 14V9.5M10 14V5M14.5 14v-6.5" />,
  analytics: <path d="M3 17h14M5.5 14V9.5M10 14V5M14.5 14v-6.5" />,
  chart: <path d="M3 17h14M5.5 14V9.5M10 14V5M14.5 14v-6.5" />,
  settings: <path d="M10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM10 2.5v2M10 15.5v2M17.5 10h-2M4.5 10h-2M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4M15.3 15.3l-1.4-1.4M6.1 6.1 4.7 4.7" />,
  institutes: <path d="M2.5 8 10 3.5 17.5 8M4.5 8.5v6.5M8 8.5v6.5M12 8.5v6.5M15.5 8.5v6.5M2.5 17h15" />,
  building: <path d="M2.5 8 10 3.5 17.5 8M4.5 8.5v6.5M8 8.5v6.5M12 8.5v6.5M15.5 8.5v6.5M2.5 17h15" />,
  monitor: (
    <>
      <rect x="2.5" y="3.5" width="15" height="10" rx="1.5" />
      <path d="M7 17h6M10 13.5V17M5.5 10l2-2.5 2 1.5 3-4" />
    </>
  ),
  billing: <path d="M5 2.5h10v15l-2-1.3-1.5 1.3L10 16.2l-1.5 1.3L7 16.2l-2 1.3zM7.5 6.5h5M7.5 9.5h5M7.5 12.5h3" />,
  invoice: <path d="M5 2.5h10v15l-2-1.3-1.5 1.3L10 16.2l-1.5 1.3L7 16.2l-2 1.3zM7.5 6.5h5M7.5 9.5h5M7.5 12.5h3" />,
  content: <path d="M5 2.5h7l3.5 3.5v11.5H5zM12 2.5V6h3.5M7.5 11l2 2 3.5-3.5" />,
  system: (
    <>
      <rect x="3" y="3" width="14" height="5" rx="1.5" />
      <rect x="3" y="12" width="14" height="5" rx="1.5" />
      <path d="M6 5.5h.01M6 14.5h.01" />
    </>
  ),
  data: <path d="M10 6.5c3.6 0 6.5-1 6.5-2.3S13.6 2 10 2 3.5 3 3.5 4.2 6.4 6.5 10 6.5ZM3.5 4.2v11.6C3.5 17 6.4 18 10 18s6.5-1 6.5-2.2V4.2M3.5 10c0 1.3 2.9 2.3 6.5 2.3s6.5-1 6.5-2.3" />,
  calendar: (
    <>
      <rect x="3" y="4.5" width="14" height="12.5" rx="2" />
      <path d="M3 8.5h14M7 2.5v4M13 2.5v4" />
    </>
  ),
  clock: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 6v4l2.6 1.6" />
    </>
  ),
  student: <path d="M10 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM4 16.5c.5-3 2.7-4.5 6-4.5s5.5 1.5 6 4.5" />,
  user: <path d="M10 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM4 16.5c.5-3 2.7-4.5 6-4.5s5.5 1.5 6 4.5" />,
  seat: <path d="M5.5 10V5.5A1.5 1.5 0 0 1 7 4h6a1.5 1.5 0 0 1 1.5 1.5V10M4 10h12v3.5H4zM5.5 13.5V16M14.5 13.5V16" />,
  inbox: <path d="M2.5 10.5 4.6 4.3c.2-.5.6-.8 1.1-.8h8.6c.5 0 .9.3 1.1.8l2.1 6.2M2.5 10.5V15c0 .8.7 1.5 1.5 1.5h12c.8 0 1.5-.7 1.5-1.5v-4.5H13l-1 2H8l-1-2z" />,
  upload: <path d="M10 13V3.5M6.5 7 10 3.5 13.5 7M3.5 13v2c0 .8.7 1.5 1.5 1.5h10c.8 0 1.5-.7 1.5-1.5v-2" />,
  teach: <path d="M3 4.5h14v8.5H3zM7 17l3-4 3 4M6 8h5M6 10.5h3" />,
  mail: (
    <>
      <rect x="2.5" y="4.5" width="15" height="11" rx="1.5" />
      <path d="m3 5.5 7 5.5 7-5.5" />
    </>
  ),
  shield: <path d="M10 2.5 16 5v4.5c0 3.8-2.5 6.7-6 8-3.5-1.3-6-4.2-6-8V5zM7.5 10l2 2 3.5-3.5" />,
  lock: (
    <>
      <rect x="4" y="9" width="12" height="8.5" rx="1.5" />
      <path d="M6.5 9V6.5a3.5 3.5 0 0 1 7 0V9" />
    </>
  ),
  progress: <path d="M3 15.5h14M3 15.5V4M6.5 12l3-3.5 2.5 2 4-5" />,
  test: <path d="M6 2.5h8l2 2v13H4v-13zM7 7.5h6M7 10.5h6M7 13.5h3" />,
  list: <path d="M7 5.5h10M7 10h10M7 14.5h10M3.5 5.5h.01M3.5 10h.01M3.5 14.5h.01" />,
  check: <path d="M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15ZM6.8 10.2l2.2 2.2 4.2-4.6" />,
  file: <path d="M5 2.5h7l3.5 3.5v11.5H5zM12 2.5V6h3.5M7.5 10h5M7.5 13h5" />,
  report: <path d="M5 2.5h7l3.5 3.5v11.5H5zM12 2.5V6h3.5M7.5 14v-2.5M10 14V9.5M12.5 14v-4" />,
  award: <path d="M10 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM7 11l-1.5 6.5L10 15.5l4.5 2L13 11" />,
  trophy: <path d="M6 3.5h8v3.5a4 4 0 0 1-8 0zM6 5H3.5v1a3 3 0 0 0 3 3M14 5h2.5v1a3 3 0 0 1-3 3M10 11v3M7 17h6M8 14h4v3H8z" />,
  spark: <path d="M10 2.5 11.8 8.2 17.5 10l-5.7 1.8L10 17.5l-1.8-5.7L2.5 10l5.7-1.8z" />,
  badge: <path d="M10 2.5 16 5v4.5c0 3.8-2.5 6.7-6 8-3.5-1.3-6-4.2-6-8V5zM10 7l1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2L6.8 9.3 9 9z" />,
  flag: <path d="M4.5 17.5V3M4.5 3.5h10l-2 3.5 2 3.5h-10" />,
  cart: <path d="M2.5 3.5h2l2 9.5h9l1.5-7H5.5M8 16.5h.01M14 16.5h.01" />,
  money: (
    <>
      <rect x="2.5" y="5" width="15" height="10" rx="1.5" />
      <circle cx="10" cy="10" r="2.2" />
      <path d="M5 7.5v.01M15 12.5v.01" />
    </>
  ),
  tag: <path d="M3 3h6.5l7.5 7.5-6.5 6.5L3 9.5zM6.5 6.5h.01" />,
  stack: <path d="M10 2.5 17.5 6 10 9.5 2.5 6zM2.5 10 10 13.5 17.5 10M2.5 14 10 17.5 17.5 14" />,
  ticket: <path d="M2.5 6.5V5h15v1.5a2 2 0 0 0 0 4V15h-15v-4.5a2 2 0 0 0 0-4M12 5v10" />,
  layout: (
    <>
      <rect x="2.5" y="3" width="15" height="14" rx="1.5" />
      <path d="M2.5 7h15M8 7v10" />
    </>
  ),
  link: <path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l2.5-2.5a3.5 3.5 0 0 0-5-5L10 5M11.5 8.5a3.5 3.5 0 0 0-5 0L4 11a3.5 3.5 0 0 0 5 5l1-1" />,
  bell: <path d="M5 13.5V9a5 5 0 0 1 10 0v4.5l1.5 1.5h-13zM8.2 17a2 2 0 0 0 3.6 0" />,
  meter: <path d="M3 14a7 7 0 1 1 14 0M10 14l3-4.5M3 14h14" />,
  support: <path d="M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15ZM10 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM4.7 4.7l3.2 3.2M12.1 12.1l3.2 3.2M15.3 4.7l-3.2 3.2M7.9 12.1l-3.2 3.2" />,
  warn: <path d="M8.9 3.3a1.3 1.3 0 0 1 2.2 0l6.3 11.6c.5.9-.2 2-1.1 2H3.7c-1 0-1.6-1.1-1.1-2zM10 8v3.5M10 14v.01" />,
  help: <path d="M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15ZM7.8 7.8a2.3 2.3 0 0 1 4.4.9c0 1.6-2.2 2-2.2 3.3M10 14.2v.01" />,
  search: <path d="M9 14.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11ZM13 13l4 4" />,
  menu: <path d="M3.5 6h13M3.5 10h13M3.5 14h13" />,
  columns: (
    <>
      <rect x="2.5" y="3.5" width="15" height="13" rx="1.5" />
      <path d="M8 3.5v13" />
    </>
  ),
  close: <path d="m5 5 10 10M15 5 5 15" />,
};

function Glyph({ name, size, stroke, className }: { name: string; size: number; stroke: number; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 20 20" width={size} height={size} className={className} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name] ?? <circle cx="10" cy="10" r="2" fill="currentColor" />}
    </svg>
  );
}

/** An area's icon on the rail and in the phone menu: 20 px, stroke 1.6. */
export function AreaIcon({ name, className }: { name: string; className?: string }) {
  return <Glyph name={name} size={20} stroke={1.6} className={className} />;
}

/** A page's icon in the page column and the menus: 16 px. */
export function PageIcon({ name, className }: { name?: string; className?: string }) {
  return <Glyph name={name ?? "dot"} size={16} stroke={1.7} className={className} />;
}

export const SHELL_ICONS = Object.keys(PATHS);
