// Pure signup→programme router. Tag-driven; never a hardcoded programme list.
export function pickProgramme(
  programmes: any[],
  goal: string,
  level: string,
  opts: { defaultId?: string; seed?: number } = {},
): string | null {
  const tagged = (programmes || []).filter((p) => p && p.signup && Array.isArray(p.signup.goals));
  const exact = tagged.filter((p) => p.signup.goals.includes(goal) && (p.signup.levels || []).includes(level));
  const goalOnly = tagged.filter((p) => p.signup.goals.includes(goal));
  const pool = exact.length ? exact : goalOnly;
  if (pool.length) {
    const seed = Math.max(0, Math.floor(opts.seed ?? 0));
    return pool[seed % pool.length].id;
  }
  if (opts.defaultId && programmes.some((p) => p.id === opts.defaultId)) return opts.defaultId;
  return null;
}
