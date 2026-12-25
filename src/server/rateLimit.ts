import { prisma } from './db'

// Échecs de connexion, gardés en base : ils comptent même si l'hébergeur fait
// tourner plusieurs copies de l'application (Vercel).
const failureWindowMs = 15 * 60 * 1000
const maxFailures = 5
const blockDurationMs = 15 * 60 * 1000

export async function isBlocked(key: string): Promise<{ blocked: boolean; retryAfterSeconds: number }> {
  const attempt = await prisma.loginAttempt.findUnique({ where: { key } })
  const left = (attempt?.blockedUntil?.getTime() ?? 0) - Date.now()
  return left > 0 ? { blocked: true, retryAfterSeconds: Math.ceil(left / 1000) } : { blocked: false, retryAfterSeconds: 0 }
}

export async function recordFailure(key: string) {
  const now = new Date()
  const expired = new Date(now.getTime() - failureWindowMs)
  await prisma.loginAttempt.deleteMany({ where: { windowStartAt: { lt: expired }, OR: [{ blockedUntil: null }, { blockedUntil: { lt: now } }] } })
  // L'incrément est fait par la base : des essais simultanés comptent tous.
  const attempt = await prisma.loginAttempt.upsert({ where: { key }, create: { key, windowStartAt: now }, update: { failures: { increment: 1 } } })
  if (attempt.failures >= maxFailures) await prisma.loginAttempt.updateMany({ where: { key }, data: { blockedUntil: new Date(now.getTime() + blockDurationMs) } })
}

export async function recordSuccess(key: string) {
  await prisma.loginAttempt.deleteMany({ where: { key } })
}

// Anti-flood en mémoire, donc par copie de l'application : une limite large qui
// ne remplace pas le blocage ci-dessus.
type ThrottleBucket = {
  count: number
  windowStartAt: number
}

const throttleBuckets: Map<string, ThrottleBucket> = ((globalThis as any).erpThrottleBuckets ??= new Map())
const maxThrottleBuckets = 20_000

export function throttle(key: string, limit: number, windowMs: number): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now()

  if (throttleBuckets.size >= maxThrottleBuckets) {
    for (const [bucketKey, bucket] of throttleBuckets) {
      if (now - bucket.windowStartAt > windowMs) throttleBuckets.delete(bucketKey)
    }
    if (throttleBuckets.size >= maxThrottleBuckets) throttleBuckets.clear()
  }

  const bucket = throttleBuckets.get(key)
  if (!bucket || now - bucket.windowStartAt > windowMs) {
    throttleBuckets.set(key, { count: 1, windowStartAt: now })
    return { allowed: true, retryAfterSeconds: 0 }
  }

  bucket.count += 1
  if (bucket.count > limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((bucket.windowStartAt + windowMs - now) / 1000),
    }
  }
  return { allowed: true, retryAfterSeconds: 0 }
}
