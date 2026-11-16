// Supabase calls that decide what the agent sees or whether its turn is kept.
// A transient failure here must never turn into a wrong outcome — a "missing"
// project, a fresh thread, an agent run with no history, a dropped reply —
// so reads are retried briefly and every failure surfaces with its real cause.

type DbError = { message: string; code?: string } | null;
type DbResponse = { data: unknown; error: DbError };

const ATTEMPTS = 3;
const BACKOFF_MS = 400;

const describe = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Run a read; retry on error; return the data (null = genuinely no row). */
export async function dbRead<R extends DbResponse>(
  label: string,
  run: () => PromiseLike<R>
): Promise<NonNullable<R["data"]> | null> {
  let lastError = "";
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const res = await run();
      if (!res.error) return (res.data ?? null) as NonNullable<R["data"]> | null;
      lastError = res.error.message;
    } catch (e) {
      lastError = describe(e);
    }
    if (attempt < ATTEMPTS) await new Promise((r) => setTimeout(r, BACKOFF_MS * attempt));
  }
  throw new Error(`Database read failed (${label}): ${lastError}`);
}

/**
 * Run a write with a client-chosen id; retry on error. A duplicate-key error
 * on a retry means the first attempt did land, so it counts as success.
 */
export async function dbWrite(
  label: string,
  run: () => PromiseLike<{ error: DbError }>
): Promise<void> {
  let lastError = "";
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const { error } = await run();
      if (!error) return;
      if (error.code === "23505" && attempt > 1) return;
      lastError = error.message;
    } catch (e) {
      lastError = describe(e);
    }
    if (attempt < ATTEMPTS) await new Promise((r) => setTimeout(r, BACKOFF_MS * attempt));
  }
  throw new Error(`Database write failed (${label}): ${lastError}`);
}
