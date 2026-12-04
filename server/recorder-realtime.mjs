import { randomUUID } from 'node:crypto';
import WebSocket, { WebSocketServer } from 'ws';
import { knownOpenAIErrorCode, writeOpenAIError } from './openai-error-log.mjs';

const origin = 'http://127.0.0.1:4192';
const path = '/api/thesis-assistant/recorder-realtime';
const bytesPerSecond = 48_000; // 24 kHz PCM16 mono
const windowBytes = bytesPerSecond / 10;
const maxTurnBytes = 25 * bytesPerSecond;

export function attachRecorderRealtime(server, apiKey, remote) {
  if (!server || !apiKey) return;
  const listener = new WebSocketServer({
    noServer: true, maxPayload: bytesPerSecond / 2,
    verifyClient: remote && (({ req }, done) => {
      const closed = new AbortController();
      const disconnect = () => closed.abort();
      req.socket.once('close', disconnect);
      const signal = AbortSignal.any([closed.signal, AbortSignal.timeout(5000)]);
      void remote.reserveQuota(req.headers, signal).then(result => {
        if (!closed.signal.aborted) {
          if (signal.aborted) done(false, 503);
          else if (result === 'accepted') done(true);
          else done(false, 429);
        }
      }).catch(() => { if (!closed.signal.aborted) done(false, 503); })
        .finally(() => req.socket.off('close', disconnect));
    }),
  });
  server.on('upgrade', (request, socket, head) => {
    if (request.url !== (remote?.path ?? path)) return;
    if (request.headers.origin !== (remote?.origin ?? origin) || (!remote &&
        (request.headers.host !== '127.0.0.1:4192' || socket.remoteAddress !== '127.0.0.1' || listener.clients.size >= 2))) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    listener.handleUpgrade(request, socket, head, client => relay(client, apiKey, remote));
  });
  server.once('close', () => {
    for (const client of listener.clients) client.terminate();
    listener.close();
  });
}

function relay(client, apiKey, remote) {
  const requestId = randomUUID();
  const upstream = new WebSocket('wss://api.openai.com/v1/realtime?intent=transcription', {
    headers: { Authorization: `Bearer ${apiKey}`, 'X-Client-Request-Id': requestId },
    handshakeTimeout: 8000,
    maxPayload: 512 * 1024,
  });
  let ready = false;
  let draining = false;
  let closed = false;
  let pendingTurns = 0;
  let speechBytes = 0;
  let quietBytes = 0;
  let receivedBytes = 0;
  let rotationOffered = false;
  const preroll = [];
  const deadline = setTimeout(() => fail('realtime_timeout'), 12_000);
  const lifetimeMs = remote?.lifetimeMs ?? 55 * 60_000;
  const handoffMs = 3000;
  const lifetime = setTimeout(remote ? offerRotation : shutdown, lifetimeMs);
  let handoffTimer;
  let drainTimer;

  const emit = event => {
    if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(event));
  };
  const send = event => upstream.send(JSON.stringify(event));
  function shutdown() {
    if (closed) return;
    closed = true;
    clearTimeout(deadline);
    clearTimeout(lifetime);
    clearTimeout(handoffTimer);
    clearTimeout(drainTimer);
    upstream.terminate();
    client.close();
  }
  function fail(reason, openaiErrorCode) {
    if (closed) return;
    (remote?.reportError ?? writeOpenAIError)({
      time: new Date().toISOString(), event: 'thesis.assistant.openai_error',
      requestId, operation: 'transcribe', stage: 'realtime', reason, openaiErrorCode,
    });
    emit({ type: 'unavailable' });
    shutdown();
  }
  function commit() {
    if (!speechBytes) return;
    speechBytes = 0;
    quietBytes = 0;
    pendingTurns++;
    send({ type: 'input_audio_buffer.commit' });
  }
  function append(capture) {
    send({ type: 'input_audio_buffer.append', audio: capture.toString('base64') });
    speechBytes += capture.byteLength;
  }
  function offerRotation() {
    if (draining || rotationOffered) return;
    rotationOffered = true;
    emit({ type: 'rotate' });
    // Let the browser send its last in-flight blocks before asking for a final phrase.
    handoffTimer = setTimeout(finish, handoffMs);
  }
  function finish() {
    if (draining || closed) return;
    if (!ready) return shutdown();
    draining = true;
    clearTimeout(handoffTimer);
    // Very short utterances need enough PCM for the provider to commit.
    if (speechBytes && speechBytes < windowBytes) append(Buffer.alloc(windowBytes - speechBytes));
    commit();
    if (!pendingTurns) return shutdown();
    drainTimer = setTimeout(shutdown, 5000);
  }

  upstream.on('open', () => send({
    type: 'session.update',
    session: { type: 'transcription', audio: { input: {
      format: { type: 'audio/pcm', rate: 24_000 },
      transcription: { model: 'gpt-live-transcribe', languages: ['ru'], delay: 'low' },
      turn_detection: null,
    } } },
  }));
  upstream.on('message', bytes => {
    if (closed) return;
    let event;
    try { event = JSON.parse(bytes.toString()); }
    catch { return fail('realtime_invalid_event'); }
    const { type, item_id: id } = event;
    if (type === 'error' || type === 'conversation.item.input_audio_transcription.failed') {
      fail('realtime_provider_error', knownOpenAIErrorCode(event.error?.code, event.error?.type));
      return;
    }
    if (type === 'session.updated') {
      ready = true;
      clearTimeout(deadline);
      emit({ type: 'ready' });
    } else if (type === 'input_audio_buffer.committed' && id) {
      emit({ type: 'committed', id });
    } else if (type === 'conversation.item.input_audio_transcription.delta' && id && typeof event.delta === 'string') {
      emit({ type: 'delta', id, text: event.delta });
    } else if (type === 'conversation.item.input_audio_transcription.completed' && id && typeof event.transcript === 'string') {
      pendingTurns = Math.max(0, pendingTurns - 1);
      emit({ type: 'completed', id, text: event.transcript.trim() });
      if (draining && !pendingTurns) shutdown();
    }
  });
  upstream.on('error', () => fail('realtime_connection_error'));
  upstream.on('close', () => fail('realtime_connection_closed'));
  client.on('close', shutdown);
  client.on('error', shutdown);
  client.on('message', (data, binary) => {
    if (!ready || draining || closed) return;
    if (!binary) {
      if (data.toString() !== 'finish') return shutdown();
      finish();
      return;
    }
    if (!data.length || data.length % 2 || upstream.bufferedAmount > 256 * 1024 || pendingTurns > 24) {
      fail('realtime_audio_overflow');
      return;
    }
    receivedBytes += data.length;
    if (remote && receivedBytes > (lifetimeMs + handoffMs) / 1000 * bytesPerSecond) {
      offerRotation();
      return finish();
    }
    for (let offset = 0; offset < data.length; offset += windowBytes) {
      const samples = data.subarray(offset, offset + windowBytes);
      let energy = 0;
      for (let index = 0; index < samples.length; index += 2) energy += (samples.readInt16LE(index) / 32768) ** 2;
      const voiced = Math.sqrt(energy / (samples.length / 2)) >= 0.009;
      if (!speechBytes && !voiced) {
        preroll.push(samples);
        if (preroll.length > 2) preroll.shift();
        continue;
      }
      for (const previous of preroll.splice(0)) append(previous);
      append(samples);
      quietBytes = voiced ? 0 : quietBytes + samples.length;
      if (quietBytes >= 7 * windowBytes || speechBytes >= maxTurnBytes) commit();
    }
  });
}
