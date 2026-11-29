import { assistantApi } from '../../server/assistant-api.mjs';

const handle = assistantApi({
  live: true,
  remote: true,
  apiKey: process.env.OPENAI_API_KEY,
  accessCode: process.env.THESIS_ASSISTANT_ACCESS_CODE,
  reportError: entry => console.error(JSON.stringify(entry)),
});

export default function assistant(req, res) {
  return handle(req, res, () => res.writeHead(404).end());
}
