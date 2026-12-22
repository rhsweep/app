// RH Sweep icon set: one 24px grid, 1.7 stroke, round joins. Drawn for this app, not from a library.
type P = { size?: number; className?: string };
const S = ({ size = 22, className, children }: P & { children: React.ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>{children}</svg>
);

export const I = {
  home: (p: P) => <S {...p}><path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" /></S>,
  tools: (p: P) => <S {...p}><rect x="4" y="4" width="6.5" height="6.5" rx="1.8" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="3.25" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="3.25" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8" /></S>,
  podium: (p: P) => <S {...p}><path d="M9 20V9.5h6V20M3.5 20v-6H9M15 20v-8.5h5.5V20M2.5 20h19" /><path d="m12 3.2.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2L9.1 5.3l2-.3z" /></S>,
  user: (p: P) => <S {...p}><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 20c1.2-3.6 4-5.3 7.5-5.3s6.3 1.7 7.5 5.3" /></S>,
  book: (p: P) => <S {...p}><path d="M4 5.5C6.5 4 9.5 4 12 5.8 14.5 4 17.5 4 20 5.5V19c-2.5-1.4-5.5-1.4-8 .4-2.5-1.8-5.5-1.8-8-.4z" /><path d="M12 5.8v13.6" /></S>,
  x: ({ size = 18, className }: P) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}><path d="M17.8 3h3.1l-6.8 7.8 8 10.2h-6.3l-4.9-6.4L5.3 21H2.2l7.3-8.4L1.8 3h6.4l4.4 5.8zm-1.1 16.2h1.7L7.4 4.7H5.6z" /></svg>,
  menu: (p: P) => <S {...p}><path d="M4 8h16M4 16h10" /></S>,
  close: (p: P) => <S {...p}><path d="m6 6 12 12M18 6 6 18" /></S>,
  back: (p: P) => <S {...p}><path d="M14.5 6 8.5 12l6 6" /></S>,
  arrow: (p: P) => <S {...p}><path d="M5 12h13M13 6.5l5.5 5.5-5.5 5.5" /></S>,
  // tools
  coins: (p: P) => <S {...p}><ellipse cx="9" cy="7" rx="5.5" ry="2.5" /><path d="M3.5 7v4c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5V7" /><path d="M9.5 16.4c.9 1.2 3.1 2.1 5.5 2.1 3 0 5.5-1.1 5.5-2.5v-4c0-1.2-1.7-2.2-4-2.4" /></S>,
  pool: (p: P) => <S {...p}><circle cx="9" cy="12" r="5.5" /><circle cx="15" cy="12" r="5.5" /></S>,
  broom: (p: P) => <S {...p}><path d="m19.5 3.5-7.2 7.2" /><path d="M12.6 10.4c-2.6-.9-5.2.2-6.6 2.8l-2.5 4.9 3.9 2.4 4.3 1c2.6-1.6 3.7-4.4 2.8-7z" /><path d="m7 19.8 1.6-3.4M10.7 20.8l1.2-3.6" /></S>,
  bridge: (p: P) => <S {...p}><path d="M2.5 16.5h19M4.5 16.5V12M19.5 16.5V12M2.5 12h19" /><path d="M4.5 12c2.2-3.5 4.7-5 7.5-5s5.3 1.5 7.5 5" /><path d="M9 12v4.5M15 12v4.5" /></S>,
  shield: (p: P) => <S {...p}><path d="M12 3.5 19 6v5.5c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6z" /><path d="m9 12 2.2 2.2L15.5 10" /></S>,
  flame: (p: P) => <S {...p}><path d="M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.4 2.6-5.3 3.6-8.3.4 1.6 1.2 2.6 2.3 3.2C11.6 6.6 13.2 4.4 15 3c-.2 3.2 3.5 5.6 3.5 11.2 0 3.9-2.6 6.8-6.5 6.8z" /><path d="M12 21c-1.6 0-2.8-1.2-2.8-2.8 0-1.8 1.6-2.6 2.2-4.2 1.4 1 3.4 2.3 3.4 4.2 0 1.6-1.2 2.8-2.8 2.8z" /></S>,
  image: (p: P) => <S {...p}><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><circle cx="9" cy="10" r="1.8" /><path d="m20.5 16-4.8-4.8L6 19.5" /></S>,
  send: (p: P) => <S {...p}><path d="M20.5 3.5 10 14" /><path d="m20.5 3.5-6.5 17-4-6.5-6.5-4z" /></S>,
  wallets: (p: P) => <S {...p}><rect x="3" y="7.5" width="16" height="12" rx="2.5" /><path d="M6 7.5V6a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v9.5a2 2 0 0 1-2 2" /><circle cx="15" cy="13.5" r="1.2" /></S>,
  api: (p: P) => <S {...p}><path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.5 4.5l-3 15" /></S>,
  map: (p: P) => <S {...p}><path d="M9 4.5 3.5 6.5v13L9 17.5l6 2 5.5-2v-13L15 6.5z" /><path d="M9 4.5v13M15 6.5v13" /></S>,
  pulse: (p: P) => <S {...p}><path d="M3 12h4l2.5-6 5 12 2.5-6h4" /></S>,
  search: (p: P) => <S {...p}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></S>,
  lock: (p: P) => <S {...p}><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></S>,
  eye: (p: P) => <S {...p}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></S>,
  layers: (p: P) => <S {...p}><path d="m12 4 8.5 4.5L12 13 3.5 8.5z" /><path d="m3.5 12.5 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5" /></S>,
  parachute: (p: P) => <S {...p}><path d="M3.5 11a8.5 8.5 0 0 1 17 0" /><path d="M3.5 11c1.4-1.3 2.9-1.3 4.25 0 1.4-1.3 2.9-1.3 4.25 0 1.4-1.3 2.9-1.3 4.25 0 1.4-1.3 2.9-1.3 4.25 0" /><path d="m3.5 11 7 6.5M20.5 11l-7 6.5M12 11v6.5" /><rect x="10" y="17.5" width="4" height="3.5" rx="1" /></S>,
  bolt: (p: P) => <S {...p}><path d="M13 3 5 13.5h6L10 21l8-10.5h-6z" /></S>,
};
export type IconName = keyof typeof I;
export function Icon({ name, size, className }: { name: IconName; size?: number; className?: string }) {
  const C = I[name];
  return <C size={size} className={className} />;
}

/** Enamel-pin icon: a glossy coloured badge with the glyph pressed into it. */
export function Pin({ name, color = "lime", size = "md" }: { name: IconName; color?: string; size?: "sm" | "md" | "lg" }) {
  const px = size === "lg" ? 34 : size === "sm" ? 21 : 26;
  return <span className={`pin ${size === "md" ? "" : size}`} data-c={color}><Icon name={name} size={px} /></span>;
}
