import { appendFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const openAIErrorLogFile = join(tmpdir(), 'thesis-desktop-vini-focus-preview', 'openai-errors.jsonl');

const transportCodes = new Set([
  'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ENETUNREACH', 'ENOTFOUND', 'EPIPE', 'ETIMEDOUT',
  'CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'ERR_TLS_CERT_ALTNAME_INVALID',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET', 'UND_ERR_RES_CONTENT_LENGTH_MISMATCH',
]);
const openAICodes = new Set([
  'account_deactivated', 'content_filter', 'context_length_exceeded', 'insufficient_quota',
  'invalid_api_key', 'invalid_request_error', 'invalid_value', 'max_output_tokens',
  'model_not_found', 'not_found_error', 'permission_denied', 'rate_limit_exceeded',
  'server_error', 'service_unavailable', 'too_many_requests', 'unsupported_parameter',
]);

export function knownOpenAIErrorCode(...codes) {
  return codes.find(code => openAICodes.has(code));
}

export async function readOpenAIErrorCode(response) {
  const reader = response.body?.getReader();
  if (!reader) return;
  try {
    if (!response.headers.get('content-type')?.includes('application/json')) return;
    const decoder = new TextDecoder();
    let size = 0;
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16_384) return;
      buffer += decoder.decode(value, { stream: true });
    }
    const { error } = JSON.parse(buffer + decoder.decode()) ?? {};
    return knownOpenAIErrorCode(error?.code, error?.type);
  } catch {
    // A malformed or interrupted error body still leaves the HTTP status and request IDs.
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export function openAIFailureCause(error, stage) {
  const transportCode = [error?.cause?.code, error?.code].find(code => transportCodes.has(code));
  if (error instanceof SyntaxError && (stage === 'response_stream' || stage === 'transcription_body')) {
    return { reason: stage === 'transcription_body' ? 'invalid_transcription_json' : 'invalid_stream_event' };
  }
  return {
    reason: stage === 'openai_request' ? 'transport_error' : 'response_read_error',
    transportCode,
  };
}

export function writeOpenAIError(entry, file = openAIErrorLogFile) {
  const line = JSON.stringify(entry);
  console.error(line);
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    appendFileSync(file, `${line}\n`, { mode: 0o600 });
  } catch {
    console.error(JSON.stringify({ event: 'thesis.assistant.openai_log_write_failed', requestId: entry.requestId }));
  }
}
