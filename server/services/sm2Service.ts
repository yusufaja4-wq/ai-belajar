import type { Sm2Rating, Sm2State } from './learningTypes.ts';

/**
 * Create initial SM-2 state for a brand-new flashcard (immediately due).
 */
export function createInitialSm2State(now: Date = new Date()): Sm2State {
  return {
    repetition: 0,
    intervalDays: 0,
    easeFactor: 2.5,
    lapses: 0,
    dueDate: now.toISOString(),
    lastReviewedAt: null,
    lastRating: null,
    status: 'new',
  };
}

/**
 * Real SM-2 Spaced Repetition Algorithm supporting 4 ratings:
 * - again (quality = 1): reset repetitions, interval = 0 (re-queue same day, +10m)
 * - hard  (quality = 3): cautious growth (interval ~1.2x or 1 day)
 * - good  (quality = 4): standard SM-2 progression (1 -> 6 -> prev * EF)
 * - easy  (quality = 5): accelerated progression (4 -> 10 -> prev * EF * 1.3)
 */
export function computeNextSm2(
  prev: Sm2State,
  rating: Sm2Rating,
  now: Date = new Date()
): Sm2State {
  const qualityMap: Record<Sm2Rating, number> = {
    again: 1,
    hard: 3,
    good: 4,
    easy: 5,
  };
  const q = qualityMap[rating];

  let repetition = prev.repetition;
  let intervalDays = prev.intervalDays;
  let easeFactor = prev.easeFactor;
  let lapses = prev.lapses;

  // Classic SM-2 ease factor update formula
  easeFactor = easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  if (easeFactor < 1.3) easeFactor = 1.3;
  if (easeFactor > 3.2) easeFactor = 3.2;
  easeFactor = Number(easeFactor.toFixed(2));

  let dueMs: number;
  let status: Sm2State['status'];

  if (rating === 'again') {
    repetition = 0;
    intervalDays = 0;
    lapses += 1;
    // Review again in 10 minutes
    dueMs = now.getTime() + 10 * 60 * 1000;
    status = 'learning';
  } else if (rating === 'hard') {
    if (repetition === 0) {
      intervalDays = 1;
      repetition = 1;
    } else {
      intervalDays = Math.max(1, Math.round(intervalDays * 1.2));
      repetition += 1;
    }
    dueMs = now.getTime() + intervalDays * 86_400_000;
    status = intervalDays >= 21 ? 'mastered' : 'review';
  } else if (rating === 'good') {
    if (repetition === 0) {
      intervalDays = 1;
    } else if (repetition === 1) {
      intervalDays = 6;
    } else {
      intervalDays = Math.max(6, Math.round(intervalDays * easeFactor));
    }
    repetition += 1;
    dueMs = now.getTime() + intervalDays * 86_400_000;
    status = intervalDays >= 21 ? 'mastered' : 'review';
  } else {
    // easy
    if (repetition === 0) {
      intervalDays = 4;
    } else if (repetition === 1) {
      intervalDays = 10;
    } else {
      intervalDays = Math.max(10, Math.round(intervalDays * easeFactor * 1.3));
    }
    repetition += 1;
    dueMs = now.getTime() + intervalDays * 86_400_000;
    status = intervalDays >= 14 ? 'mastered' : 'review';
  }

  return {
    repetition,
    intervalDays,
    easeFactor,
    lapses,
    dueDate: new Date(dueMs).toISOString(),
    lastReviewedAt: now.toISOString(),
    lastRating: rating,
    status,
  };
}

export function previewSm2Intervals(prev: Sm2State, now: Date = new Date()): Record<Sm2Rating, number> {
  return {
    again: computeNextSm2(prev, 'again', now).intervalDays,
    hard: computeNextSm2(prev, 'hard', now).intervalDays,
    good: computeNextSm2(prev, 'good', now).intervalDays,
    easy: computeNextSm2(prev, 'easy', now).intervalDays,
  };
}

export function isCardOverdue(sm2: Sm2State, now: Date = new Date()): boolean {
  if (sm2.status === 'new') return false;
  const dueMs = new Date(sm2.dueDate).getTime();
  // Overdue if due date passed by more than 24 hours
  return dueMs < now.getTime() - 86_400_000;
}

export function isCardDueToday(sm2: Sm2State, now: Date = new Date()): boolean {
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  return new Date(sm2.dueDate).getTime() <= endOfToday.getTime();
}
