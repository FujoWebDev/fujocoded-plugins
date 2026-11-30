export interface LookupCacheOptions {
  /**
   * How long a successful answer is kept after it settles. `0` forgets it
   * right away, so only work in flight is shared; `Infinity` keeps it for
   * the cache's lifetime.
   */
  keepMs: number;
}

export interface LookupRequest<Value> {
  key: string;
  /** The work to share. Its `signal` aborts once every caller has given up. */
  run: (signal: AbortSignal) => Promise<Value>;
  /** Cancels only this caller's wait. */
  signal?: AbortSignal;
}

export type LookupCache<Value> = (
  request: LookupRequest<Value>,
) => Promise<Value>;

/**
 * Shares lookups for the same key and caches successful results.
 *
 * - Calls for the same key share one lookup while it's running
 * - Successful results are cached for `keepMs`
 * - Failures aren't cached, so the next call tries again
 * - Each caller's `signal` cancels only its own wait
 * - The lookup is cancelled only when all callers have cancelled their waits
 */
export function createLookupCache<Value>({
  keepMs,
}: LookupCacheOptions): LookupCache<Value> {
  interface Run {
    answer: Promise<Value>;
    controller: AbortController;
    waiting: number;
    expiresAt?: number;
  }
  const known = new Map<string, Run>();

  // Answers kept forever never expire, and with `keepMs: 0` none are kept.
  const expires = keepMs > 0 && Number.isFinite(keepMs);
  const dropExpired = () => {
    const now = Date.now();
    for (const [knownKey, { expiresAt }] of known) {
      if (expiresAt !== undefined && expiresAt <= now) {
        known.delete(knownKey);
      }
    }
  };

  const start = ({ key, run: work }: LookupRequest<Value>): Run => {
    if (expires) {
      dropExpired();
    }
    const controller = new AbortController();
    const settle = async (): Promise<Value> => {
      // Let start() cache this run first. If work() throws immediately,
      // the catch below can then remove the failed lookup.
      await Promise.resolve();
      try {
        const answer = await work(controller.signal);
        run.expiresAt = Date.now() + keepMs;
        if (keepMs <= 0 && known.get(key) === run) {
          known.delete(key);
        }
        return answer;
      } catch (error) {
        if (known.get(key) === run) {
          known.delete(key);
        }
        throw error;
      }
    };
    const run: Run = { controller, waiting: 0, answer: settle() };

    known.set(key, run);
    return run;
  };

  return (request: LookupRequest<Value>): Promise<Value> => {
    const { key, signal } = request;
    if (signal?.aborted) {
      return Promise.reject(signal.reason);
    }
    const current = known.get(key);
    const fresh =
      current &&
      (current.expiresAt === undefined || current.expiresAt > Date.now());
    const run = fresh ? current : start(request);
    // Every caller counts, including ones that can never abort: as long
    // as one is still waiting, the shared run stays alive.
    run.waiting += 1;
    if (!signal) {
      return run.answer;
    }

    return new Promise<Value>((resolve, reject) => {
      const onAbort = () => {
        run.waiting -= 1;
        if (run.waiting === 0) {
          // A new caller needs a fresh lookup even if the cancelled one
          // is still waiting for fetch to finish.
          if (known.get(key) === run) {
            known.delete(key);
          }
          run.controller.abort(signal.reason);
        }
        reject(signal.reason);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      const wait = async (): Promise<void> => {
        try {
          resolve(await run.answer);
        } catch (error) {
          reject(error);
        } finally {
          signal.removeEventListener("abort", onAbort);
        }
      };
      void wait();
    });
  };
}
