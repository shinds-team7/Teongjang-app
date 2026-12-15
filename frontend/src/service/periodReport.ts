export function reportRange(start: string, end: string) {
  const a = Date.parse(start + "T00:00:00Z");
  const b = Date.parse(end + "T00:00:00Z");
  const day = 86400000;
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a || b - a >= 366 * day) return;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { start, end, previousStart: iso(a - (b - a) - day), previousEnd: iso(a - day) };
}
