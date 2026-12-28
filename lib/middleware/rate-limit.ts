import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { consumeRateLimit, peekRateLimit } from '@/lib/services/auth/rate-limit-service';
import { InvalidAccessCodeError } from '@/lib/errors';
import { logger } from '@/lib/utils/logger';

// Counters live in Postgres (putting_league.rate_limits) so limits hold across serverless
// instances. If the store is unreachable, requests are allowed (fail open) and the
// failure is logged: rate limiting must not take scoring down with it.

interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
}

const defaultConfig: RateLimitConfig = {
  windowMs: 60 * 1000, // 1 minute
  maxRequests: 60, // 60 requests per minute
};

const strictConfig: RateLimitConfig = {
  windowMs: 60 * 1000, // 1 minute
  maxRequests: 10, // 10 requests per minute for sensitive operations
};

// Venue traffic shares IPs (venue Wi-Fi, carrier NAT), so limits on routes used
// during an event are deliberately generous: they only need to stop runaway
// clients and abuse, not normal use by a crowd.

/**
 * Public scoring traffic: every scorer page load and frame save is a request.
 * Access-code guessing is limited separately by failed attempts.
 */
const scoringConfig: RateLimitConfig = {
  windowMs: 60 * 1000,
  maxRequests: 500,
};

/**
 * Failed access-code attempts per IP. Leaves room for a check-in rush of typos;
 * guessing a 6+ character code at this rate is still hopeless.
 */
const accessCodeFailureConfig: RateLimitConfig = {
  windowMs: 60 * 1000,
  maxRequests: 30,
};

/**
 * Public bracket views. The page refetches on every match update, so a handful of
 * spectators (or a TV in presentation mode) on one IP easily make 100+ requests/min.
 */
const publicBracketConfig: RateLimitConfig = {
  windowMs: 60 * 1000,
  maxRequests: 1000,
};

/**
 * Public event stats. The live page polls about every 30 s, so a venue's shared IP
 * stays far below this; the limit only stops runaway clients.
 */
const publicStatsConfig: RateLimitConfig = {
  windowMs: 60 * 1000,
  maxRequests: 600,
};

function getClientIp(request: Request): string {
  // request.ip is available on Vercel/Edge runtime but not in all environments
  const ip = (request as NextRequest & { ip?: string }).ip;
  if (ip) {
    return ip;
  }
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  const realIp = request.headers.get('x-real-ip');
  if (realIp) {
    return realIp.trim();
  }
  return 'unknown';
}

export async function checkRateLimit(
  request: Request,
  routeKey: string,
  config: RateLimitConfig = defaultConfig
): Promise<{ allowed: boolean; remaining: number; resetTime: number }> {
  const key = `${getClientIp(request)}:${routeKey}`;

  try {
    const { count, resetTime } = await consumeRateLimit(key, config.windowMs);
    return {
      allowed: count <= config.maxRequests,
      remaining: Math.max(0, config.maxRequests - count),
      resetTime,
    };
  } catch (error) {
    logger.warn('Rate limit store unavailable; allowing request', {
      routeKey,
      error: error instanceof Error ? error.message : String(error),
    });
    return { allowed: true, remaining: config.maxRequests, resetTime: Date.now() + config.windowMs };
  }
}

export function rateLimitResponse(resetTime: number): NextResponse {
  const retryAfter = Math.max(1, Math.ceil((resetTime - Date.now()) / 1000));
  return NextResponse.json(
    { error: 'Too many requests. Please try again later.' },
    {
      status: 429,
      headers: {
        'Retry-After': String(retryAfter),
      },
    }
  );
}

export async function withRateLimit(
  request: Request,
  routeKey: string,
  config: RateLimitConfig = defaultConfig
): Promise<NextResponse | null> {
  const result = await checkRateLimit(request, routeKey, config);
  if (!result.allowed) {
    return rateLimitResponse(result.resetTime);
  }
  return null;
}

export async function withStrictRateLimit(
  request: Request,
  routeKey: string
): Promise<NextResponse | null> {
  return withRateLimit(request, routeKey, strictConfig);
}

export async function withPublicBracketRateLimit(
  request: Request
): Promise<NextResponse | null> {
  return withRateLimit(request, 'public:bracket', publicBracketConfig);
}

export async function withPublicStatsRateLimit(
  request: Request
): Promise<NextResponse | null> {
  return withRateLimit(request, 'public:stats', publicStatsConfig);
}

const ACCESS_CODE_FAILURE_KEY = 'score:access-code-failure';

/**
 * Rate limit for access-code (public scoring) routes:
 * - all requests count against a generous shared scoring limit, and
 * - an IP with too many recent failed access codes is blocked until the window resets.
 * Pair with `recordAccessCodeFailure` in the route's error handler.
 */
export async function withScoringRateLimit(request: Request): Promise<NextResponse | null> {
  const key = `${getClientIp(request)}:${ACCESS_CODE_FAILURE_KEY}`;
  try {
    const failures = await peekRateLimit(key, accessCodeFailureConfig.windowMs);
    if (failures.count >= accessCodeFailureConfig.maxRequests) {
      return rateLimitResponse(failures.resetTime);
    }
  } catch (error) {
    logger.warn('Rate limit store unavailable; allowing request', {
      routeKey: ACCESS_CODE_FAILURE_KEY,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return withRateLimit(request, 'score', scoringConfig);
}

/**
 * Count a failed access-code attempt against the caller's IP. No-op for other errors.
 */
export async function recordAccessCodeFailure(request: Request, error: unknown): Promise<void> {
  if (!(error instanceof InvalidAccessCodeError)) {
    return;
  }
  await checkRateLimit(request, ACCESS_CODE_FAILURE_KEY, accessCodeFailureConfig);
}

export function withPracticeRateLimit(request: Request) {
  return withRateLimit(request, 'practice', scoringConfig);
}

/** A page's own read of who is viewing it, made by every signed-in visitor at a venue. */
export function withMyPlayerRateLimit(request: Request) {
  return withRateLimit(request, 'me:player:self', scoringConfig);
}
