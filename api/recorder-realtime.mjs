import { createServer } from 'node:http';
import config from '../src/assistantApiConfig.json' with { type: 'json' };
import { createDailyQuota } from '../server/assistant-quota.mjs';
import { attachRecorderRealtime } from '../server/recorder-realtime.mjs';

const token = process.env.BLOB_READ_WRITE_TOKEN;
const apiKey = process.env.OPENAI_API_KEY;
const enabled = Boolean(token && apiKey);
const server = createServer((_req, res) => res.writeHead(enabled ? 426 : 503).end());
if (enabled) {
  attachRecorderRealtime(server, apiKey, {
    path: '/api/recorder-realtime',
    origin: config.publishedOrigin,
    lifetimeMs: 285_000,
    reserveQuota: createDailyQuota({ token }),
    reportError: entry => console.error(JSON.stringify(entry)),
  });
} else {
  server.on('upgrade', (_req, socket) => socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n'));
}

export default server;
