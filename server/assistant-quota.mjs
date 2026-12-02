import { get, put, BlobPreconditionFailedError } from '@vercel/blob';
import { createHmac } from 'node:crypto';
import { isIP, SocketAddress } from 'node:net';

const pathname = 'thesis-assistant-daily.json';
const visitorLimit = 10;
const dailyLimit = 50;
const moscowDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function createDailyQuota({ token, read = get, write = put, now = () => new Date() }) {
  return async (headers, signal) => {
    const ip = headers['x-vercel-forwarded-for'];
    const family = typeof ip === 'string' ? isIP(ip) : 0;
    if (!family) throw new Error('Missing Vercel visitor address');
    const address = new SocketAddress({ address: ip, family: family === 6 ? 'ipv6' : 'ipv4' }).address;
    const day = moscowDay.format(now());
    const visitor = createHmac('sha256', token).update(day + '\n' + address).digest('hex');
    const options = { access: 'private', token, abortSignal: signal };

    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await read(pathname, { ...options, useCache: false });
      let total = 0;
      let visitors = {};
      if (current) {
        const saved = await new Response(current.stream).json();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(saved.day) || saved.day > day
          || !current.blob.etag) throw new Error('Invalid quota state');
        if (saved.day === day) {
          ({ total, visitors } = saved);
          if (!Number.isInteger(total) || total < 0 || !visitors || typeof visitors !== 'object'
            || Array.isArray(visitors) || Object.entries(visitors).some(([key, count]) =>
              !/^[a-f0-9]{64}$/.test(key) || !Number.isInteger(count) || count < 1)
            || Object.values(visitors).reduce((sum, count) => sum + count, 0) !== total) {
            throw new Error('Invalid quota counters');
          }
        }
      }

      if (total >= dailyLimit) return 'daily';
      const count = visitors[visitor] ?? 0;
      if (count >= visitorLimit) return 'visitor';
      visitors[visitor] = count + 1;
      try {
        // A stale read must never overwrite a reservation made by another function.
        await write(pathname, JSON.stringify({ day, total: total + 1, visitors }), {
          ...options, contentType: 'application/json', addRandomSuffix: false, ttlDays: 2,
          ...(current ? { ifMatch: current.blob.etag } : { allowOverwrite: false }),
        });
        return 'accepted';
      } catch (error) {
        if (!(error instanceof BlobPreconditionFailedError)) throw error;
      }
    }
    throw new Error('Concurrent quota reservations');
  };
}
