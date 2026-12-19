/** Coin Trail seal: dust trailing into one coin, inside a ring. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="14" cy="14" r="13" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="17" cy="14" r="4.6" fill="currentColor" />
      <circle cx="10.3" cy="14" r="1.6" fill="currentColor" />
      <circle cx="6.9" cy="14" r="1" fill="currentColor" opacity=".7" />
    </svg>
  );
}

export function Brand() {
  return (
    <a href="/" className="brand" aria-label="RH Sweep home">
      <Mark />
      RH Sweep
    </a>
  );
}
