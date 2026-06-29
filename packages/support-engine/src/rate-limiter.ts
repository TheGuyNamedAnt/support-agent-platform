/**
 * Rate limiter, budget tracker, and retry utilities.
 */

// --- Rate Limiting (per user_hash) ---

interface RateBucket {
  count: number;
  windowStart: number;
}

const userBuckets = new Map<string, RateBucket>();

const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute
const RATE_LIMIT_MAX = 5; // 5 messages per minute per user

/**
 * Check if a user has exceeded their rate limit.
 * Returns true if the message should be processed, false if rate-limited.
 */
export function checkRateLimit(userHash: string): boolean {
  const now = Date.now();
  const bucket = userBuckets.get(userHash);

  if (!bucket || now - bucket.windowStart > RATE_LIMIT_WINDOW_MS) {
    // New window
    userBuckets.set(userHash, { count: 1, windowStart: now });
    return true;
  }

  if (bucket.count >= RATE_LIMIT_MAX) {
    return false; // Rate limited
  }

  bucket.count++;
  return true;
}

/**
 * Clean stale rate limit entries (call periodically).
 */
export function cleanRateLimits(): void {
  const now = Date.now();
  for (const [key, bucket] of userBuckets) {
    if (now - bucket.windowStart > RATE_LIMIT_WINDOW_MS * 2) {
      userBuckets.delete(key);
    }
  }
}

// Clean every 5 minutes
setInterval(cleanRateLimits, 5 * 60_000);

// --- Budget Tracker (daily Claude call cap) ---

interface DailyBudget {
  date: string; // YYYY-MM-DD
  callCount: number;
}

let dailyBudget: DailyBudget = {
  date: new Date().toISOString().slice(0, 10),
  callCount: 0,
};

const DAILY_CALL_LIMIT = parseInt(process.env.DAILY_CLAUDE_CALL_LIMIT || '200', 10);

/**
 * Check if we're within the daily Claude call budget.
 * Returns true if allowed, false if budget exceeded.
 */
export function checkBudget(): boolean {
  const today = new Date().toISOString().slice(0, 10);

  // Reset on new day
  if (dailyBudget.date !== today) {
    dailyBudget = { date: today, callCount: 0 };
  }

  if (dailyBudget.callCount >= DAILY_CALL_LIMIT) {
    return false;
  }

  dailyBudget.callCount++;
  return true;
}

export function getBudgetStatus(): { used: number; limit: number } {
  return { used: dailyBudget.callCount, limit: DAILY_CALL_LIMIT };
}

// --- Retry with Exponential Backoff ---

export async function withRetry<T>(
  fn: () => PromiseLike<T>,
  label: string,
  maxRetries = 3,
  baseDelayMs = 1000
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        const delay = baseDelayMs * Math.pow(2, attempt);
        console.warn(`[retry] ${label} failed (attempt ${attempt + 1}/${maxRetries + 1}), retrying in ${delay}ms`);
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }

  throw lastError;
}

// --- Structured Logging ---

type LogLevel = 'info' | 'warn' | 'error';

interface LogEntry {
  ts: string;
  level: LogLevel;
  event: string;
  [key: string]: unknown;
}

export function structuredLog(level: LogLevel, event: string, data?: Record<string, unknown>): void {
  const entry: LogEntry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...data,
  };
  const line = JSON.stringify(entry);

  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

// --- Metrics (in-memory counters) ---

const metrics = {
  messagesProcessed: 0,
  messagesRateLimited: 0,
  claudeCalls: 0,
  claudeErrors: 0,
  escalations: 0,
  budgetExceeded: 0,
  startedAt: Date.now(),
};

export function incrementMetric(key: keyof typeof metrics): void {
  if (typeof metrics[key] === 'number') {
    (metrics[key] as number)++;
  }
}

export function getMetrics(): typeof metrics & { uptimeSeconds: number } {
  return {
    ...metrics,
    uptimeSeconds: Math.floor((Date.now() - metrics.startedAt) / 1000),
  };
}
