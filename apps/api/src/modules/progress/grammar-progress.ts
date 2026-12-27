import { ExerciseType, ExerciseTypeProgress, TopicProgress } from '@cro/shared';

/** One counted row per enabled exercise type of a topic, as returned by the progress SQL aggregate. */
export interface ExerciseTypeCountRow {
  exerciseType: ExerciseType;
  done: number;
  total: number;
}

/**
 * Cycle progress percent, rounded down so 100 appears only when `done === total`.
 * Returns 0 when `total` is 0.
 */
export function progressPercent(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.floor((done * 100) / total);
}

/**
 * Builds a topic's progress from its per-type counts. Every row becomes an
 * {@link ExerciseTypeProgress} entry (including types with 0 items); the topic
 * aggregate sums done/total over types with `total > 0`, so it is weighted by items.
 * `done` is clamped to `total` defensively.
 */
export function buildTopicProgress(topicId: string, rows: ExerciseTypeCountRow[]): TopicProgress {
  let done = 0;
  let total = 0;

  const exerciseTypes: ExerciseTypeProgress[] = rows.map((row) => {
    const typeTotal = Math.max(0, row.total);
    const typeDone = Math.min(Math.max(0, row.done), typeTotal);

    if (typeTotal > 0) {
      done += typeDone;
      total += typeTotal;
    }

    return {
      exerciseType: row.exerciseType,
      done: typeDone,
      total: typeTotal,
      percent: progressPercent(typeDone, typeTotal),
    };
  });

  return { topicId, done, total, percent: progressPercent(done, total), exerciseTypes };
}
