import { assistantApi } from '../../server/assistant-api.mjs';
import { createDailyQuota } from '../../server/assistant-quota.mjs';

const token = process.env.BLOB_READ_WRITE_TOKEN;

const handle = assistantApi({
  live: true,
  remote: true,
  recorderRealtime: true,
  apiKey: process.env.OPENAI_API_KEY,
  reserveQuota: token ? createDailyQuota({ token }) : undefined,
  reportError: entry => console.error(JSON.stringify(entry)),
});

export default function assistant(req, res) {
  return handle(req, res, () => res.writeHead(404).end());
}
