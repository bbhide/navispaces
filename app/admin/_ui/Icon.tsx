/** Line icons for the staff area, drawn on a 20 by 20 grid. Always beside words, or on a button that has a name. */
const PATHS = {
  dashboard: "M3 3h6v8H3zM11 3h6v4h-6zM11 9h6v8h-6zM3 13h6v4H3z",
  projects: "M4 17V4l7-2v15M11 7h5v10M2 17h16M7 6h1M7 9h1M7 12h1M13.5 10h.5M13.5 13h.5",
  areas: "M2.5 5 7 3l6 2 4.5-2v12L13 17l-6-2-4.5 2zM7 3v12M13 5v12",
  review: "M10 18s6-5.2 6-10a6 6 0 1 0-12 0c0 4.8 6 10 6 10zM7.5 8l1.8 1.8L12.7 6.5",
  sheet: "M3 3h14v14H3zM3 8h14M3 12.5h14M8.5 8v9",
  imports: "M10 2v10M6 8.5l4 4 4-4M3 14v3h14v-3",
  desk: "M5 2.5h2.5l1.5 4-2 1.5a10 10 0 0 0 5 5l1.5-2 4 1.5V15a2.5 2.5 0 0 1-2.5 2.5A12.5 12.5 0 0 1 2.5 5 2.5 2.5 0 0 1 5 2.5z",
  staff: "M7.5 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 17c0-3 2.5-5 5.5-5s5.5 2 5.5 5M13 3.5a3 3 0 0 1 0 5.5M15 12.5c1.8.7 3 2.4 3 4.5",
  activity: "M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM10 5.5V10l3 2",
  menu: "M2 5h16M2 10h16M2 15h16",
  search: "M8.5 14a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM12.5 12.5 17 17",
  close: "M5 5l10 10M15 5 5 15",
  down: "M5 8l5 5 5-5",
  up: "M5 12l5-5 5 5",
  sort: "M6.5 8 10 4.5 13.5 8M6.5 12l3.5 3.5 3.5-3.5",
  tick: "M4 10.5l4 4 8-9",
  filter: "M3 5h14M6 10h8M8.5 15h3",
  plus: "M10 4v12M4 10h12",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
