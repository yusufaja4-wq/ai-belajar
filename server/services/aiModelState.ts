const modelCooldownUntil = new Map<string, number>();

const MINUTE_COOLDOWN_MS = 10 * 60 * 1000;
const DAILY_QUOTA_COOLDOWN_MS = 60 * 60 * 1000;

export function isDailyQuotaError(msg: string): boolean {
  return /requests per day|quota.*day|daily/i.test(msg);
}

export function markModelRateLimited(model: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  const ttl = isDailyQuotaError(msg) ? DAILY_QUOTA_COOLDOWN_MS : MINUTE_COOLDOWN_MS;
  modelCooldownUntil.set(model, Date.now() + ttl);
}

export function getOrderedModels<T extends string>(candidates: readonly T[]): T[] {
  const now = Date.now();
  const ready = candidates.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= now);
  return ready.length > 0 ? [...ready] : [...candidates];
}
