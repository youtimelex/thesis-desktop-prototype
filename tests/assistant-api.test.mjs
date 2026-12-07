import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { assistantApi } from '../server/assistant-api.mjs';
import { createDailyQuota } from '../server/assistant-quota.mjs';
import { recorderPhrases } from '../server/recorder-wav.mjs';
import { BlobPreconditionFailedError } from '@vercel/blob';
import { writeOpenAIError } from '../server/openai-error-log.mjs';

const origin = 'http://127.0.0.1:4192';
const question = {
  question: 'Сколько длится пилот?',
  sources: [{ recordId: 'team-sync', title: 'Синхронизация команды', material: 'summary', text: 'Пилот продлится две недели.' }],
  attachments: [],
  history: [],
};

async function call(handler, action, body, contentType, requestOrigin = origin, method = 'POST') {
  const req = Object.assign(Readable.from([Buffer.from(body)]), {
    url: `/api/thesis-assistant/${action}`,
    method,
    headers: { host: '127.0.0.1:4192', origin: requestOrigin, 'content-type': contentType, 'x-vercel-forwarded-for': '192.0.2.1' },
    socket: { remoteAddress: '127.0.0.1' },
  });
  const res = Object.assign(new EventEmitter(), {
    status: 0, output: '', headersSent: false, headers: new Headers(),
    setHeader(name, value) { this.headers.set(name, value); },
    writeHead(status) { this.status = status; this.headersSent = true; },
    flushHeaders() {},
    write(value) { this.output += value; },
    end(value = '') { this.output += value; },
  });
  await handler(req, res, () => assert.fail('Route fell through'));
  return res;
}

test('published API shares quota across answers and dictation and fails closed', async () => {
  const published = 'https://thesis-desktop-demo.layero.app';
  const calls = [];
  let reservations = 0;
  let quota = 'accepted';
  const reserveQuota = async headers => {
    assert.equal(headers['x-vercel-forwarded-for'], '192.0.2.1');
    reservations++;
    if (quota === 'unavailable') throw new Error('test storage outage');
    return quota;
  };
  const handler = assistantApi({
    live: true, remote: true, apiKey: 'fixture', reserveQuota, reportError() {},
    send: async url => {
      calls.push(url.split('/').at(-1));
      if (url.endsWith('transcriptions')) return Response.json({ text: 'Две недели.' });
      return new Response('data: {"type":"response.output_text.delta","delta":"Две недели."}\n\ndata: {"type":"response.completed"}\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      });
    },
  });
  const status = await call(handler, 'status', '', '', published, 'GET');
  assert.deepEqual(JSON.parse(status.output), { live: true, speakerDiarizationMaxBytes: 4_000_000 });
  const unconfigured = assistantApi({ live: true, remote: true, apiKey: 'fixture', send: () => assert.fail('Unexpected provider call') });
  assert.equal((await call(unconfigured, 'answer', JSON.stringify(question), 'application/json', published)).status, 503);
  const preflight = await call(handler, 'answer', '', '', published, 'OPTIONS');
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), published);
  assert.equal(preflight.headers.get('Access-Control-Allow-Headers'), 'Content-Type');
  const elsewhere = await call(handler, 'answer', '', 'application/json', origin);
  assert.equal(elsewhere.status, 403);
  assert.equal(elsewhere.headers.has('Access-Control-Allow-Origin'), false);
  assert.equal((await call(handler, 'answer', '{}', 'application/json', published)).status, 400);
  assert.equal(reservations, 0);
  assert.equal((await call(handler, 'answer', JSON.stringify(question), 'application/json', published)).status, 200);
  assert.equal((await call(handler, 'transcribe', 'test audio', 'audio/webm', published)).status, 200);
  for (const [result, expected] of [['visitor', 429], ['daily', 429], ['unavailable', 503]]) {
    quota = result;
    assert.equal((await call(handler, 'answer', JSON.stringify(question), 'application/json', published)).status, expected);
  }
  assert.equal(reservations, 5);
  assert.deepEqual(calls, ['responses', 'transcriptions']);
});

test('preparation verifies the quote against the cited record, respects quota and rejects unsupported points', async () => {
  const sources = [
    { ...question.sources[0], createdAt: '2026-08-23', text: 'Начнём с **двух недель**.' },
    { recordId: 'other', title: 'Отчёт', material: 'transcript', createdAt: '2026-08-25', text: 'Когда получим отчёт?' },
  ];
  const payload = { meetingTitle: 'Комитет', startsAt: '2026-08-27', sources };
  const published = 'https://thesis-desktop-demo.layero.app';
  const decision = { text: 'Начать с двух недель.', source: 1, quote: 'Начнём с двух недель' };
  const openQuestion = { text: 'Когда будет отчёт?', source: 2, quote: 'Когда получим отчёт?' };
  let output = { decisions: [decision, { ...decision, source: 42 }], questions: [openQuestion, { ...openQuestion, source: 1 }] };
  let reservations = 0;
  const handler = assistantApi({ live: true, remote: true, apiKey: 'fixture', reportError() {},
    reserveQuota: async () => { reservations++; return 'accepted'; },
    send: async (_, { body }) => {
      const request = JSON.parse(body);
      assert.equal(request.model, 'gpt-6.2-sol');
      assert.equal(request.reasoning.effort, 'medium');
      assert.equal(request.text.format.type, 'json_schema');
      assert.deepEqual(JSON.parse(request.input).records.map(r => r.createdAt), sources.map(s => s.createdAt));
      return Response.json({status: 'completed', output: [{type: 'message', content: [{type: 'output_text', text: JSON.stringify(output)}]}]});
    },
  });
  const run = body => call(handler, 'preparation', JSON.stringify(body), 'application/json', published);
  assert.equal((await call(handler, 'preparation', '', '', published, 'OPTIONS')).status, 204);
  assert.equal((await run({ ...payload, sources: [] })).status, 400);
  assert.equal((await run({ ...payload, startsAt: '2026-08-24' })).status, 400);
  assert.equal(reservations, 0);
  const valid = await run(payload);
  assert.equal(valid.status, 200);
  assert.deepEqual(JSON.parse(valid.output), {
    decisions: [{ text: decision.text, recordId: 'team-sync' }],
    questions: [{ text: openQuestion.text, recordId: 'other' }],
  });
  output = { decisions: [{ ...decision, source: 2 }], questions: [] };
  assert.equal((await run(payload)).status, 502);
  output = { decisions: [], questions: [] };
  assert.deepEqual(JSON.parse((await run(payload)).output), output);
  assert.equal(reservations, 3);
});

test('published recorder checkpoints can use longer WAV fragments without changing other upload limits', async () => {
  const published = 'https://thesis-desktop-demo.layero.app';
  const wav = Buffer.alloc(120 * 32_000 + 44);
  let reservations = 0;
  const handler = assistantApi({
    live: true, remote: true, recorderRealtime: true, apiKey: 'fixture',
    reserveQuota: async () => { reservations++; return 'accepted'; },
    send: async (_, { body }) => {
      assert.equal(body.get('model'), 'whisper-1');
      assert.equal(body.get('file').size, wav.length);
      return Response.json({ text: 'Продолжение записи.' });
    },
    reportError() {},
  });
  const status = await call(handler, 'status', '', '', published, 'GET');
  assert.equal(JSON.parse(status.output).recorderPartSeconds, 120);
  assert.equal((await call(handler, 'transcribe?timestamps=word', wav, 'audio/wav', published)).status, 413);
  assert.equal((await call(handler, 'transcribe?timestamps=word&preview=1', wav, 'audio/wav', published)).status, 200);
  assert.equal((await call(handler, 'transcribe?timestamps=word&longRecording=1', wav, 'audio/wav', published)).status, 200);
  assert.equal(reservations, 2);
});

test('local recorder transcribes across quiet pauses and returns word times on the original timeline', async () => {
  const rate = 24_000;
  const wav = Buffer.alloc(44 + 11 * rate * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  const silent = Buffer.from(wav);
  for (const start of [3, 7]) {
    for (let sample = start * rate; sample < (start + 1) * rate; sample++) wav.writeInt16LE(300, 44 + sample * 2);
  }
  let requests = 0;
  const handler = assistantApi({
    live: true, apiKey: 'fixture',
    reportError() {},
    send: async (_, { body }) => {
      requests++;
      const packed = Buffer.from(await body.get('file').arrayBuffer());
      assert.equal(packed.length, 44 + 1.6 * rate * 2);
      assert.equal(packed.readUInt32LE(4), packed.length - 8);
      assert.equal(packed.readUInt32LE(40), packed.length - 44);
      assert.equal(packed.readInt16LE(44 + 0.3 * rate * 2), 300);
      const word = requests === 1 ? 'Продолжение' : 'следует';
      return Response.json({
        text: word,
        words: [{ word, start: 0.3, end: 0.8 }],
      });
    },
  });
  assert.equal((await call(handler, 'transcribe?timestamps=word', silent, 'audio/wav')).status, 422);
  assert.equal(requests, 0);
  const result = await call(handler, 'transcribe?timestamps=word', wav, 'audio/wav');
  assert.equal(result.status, 200);
  const { transcript, words } = JSON.parse(result.output);
  assert.equal(requests, 2);
  assert.equal(transcript, 'Продолжение\nследует');
  assert.deepEqual(words.map(({ from, to, start, end }) => [transcript.slice(from, to), +start.toFixed(2), +end.toFixed(2)]),
    [['Продолжение', 3, 3.5], ['следует', 7, 7.5]]);

  let reservations = 0;
  const publishedHandler = assistantApi({
    live: true, remote: true, apiKey: 'fixture',
    reserveQuota: async () => { reservations++; return 'accepted'; },
    send: async (_, { body }) => {
      assert.equal(body.get('file').size, 44 + 1.6 * rate * 2);
      requests++;
      return Response.json({ text: 'Тестовая фраза.' });
    },
  });
  const publishedResult = await call(publishedHandler, 'transcribe?timestamps=word&longRecording=1', wav, 'audio/wav',
    'https://thesis-desktop-demo.layero.app');
  assert.equal(publishedResult.status, 200);
  assert.equal(requests, 4);
  assert.equal(reservations, 1);

  // When there is room for only one split, keep the longest pause as a boundary.
  wav.writeInt16LE(300, 44 + rate);
  assert.deepEqual(recorderPhrases(wav, 2).map(({ start }) => start), [0, 6.7]);
});

test('daily quota atomically limits visitors and the whole demo and resets at Moscow midnight', async () => {
  let payload;
  let revision = 0;
  let now = new Date('2026-12-02T20:59:59Z');
  const reserve = createDailyQuota({
    token: 'fixture',
    now: () => now,
    read: async (_path, options) => {
      assert.equal(options.useCache, false);
      if (payload) return { stream: new Response(payload).body, blob: { etag: String(revision) } };
      return null;
    },
    write: async (_path, next, options) => {
      if (payload ? options.ifMatch !== String(revision) : options.allowOverwrite !== false) {
        throw new BlobPreconditionFailedError();
      }
      payload = next;
      revision++;
    },
  });
  const from = id => reserve({ 'x-vercel-forwarded-for': `192.0.2.${id}` });
  for (let count = 0; count < 9; count++) assert.equal(await from(1), 'accepted');
  assert.deepEqual((await Promise.all([from(1), from(1)])).sort(), ['accepted', 'visitor']);
  for (let id = 2; id <= 4; id++) {
    for (let count = 0; count < 10; count++) assert.equal(await from(id), 'accepted');
  }
  for (let count = 0; count < 9; count++) assert.equal(await from(5), 'accepted');
  assert.deepEqual((await Promise.all([from(5), from(6)])).sort(), ['accepted', 'daily']);
  assert.equal(JSON.parse(payload).total, 50);
  assert.equal(payload.includes('192.0.2.'), false);
  assert.equal(await from(7), 'daily');
  now = new Date('2026-12-02T21:00:00Z');
  assert.equal(await from(1), 'accepted');
  assert.equal(JSON.parse(payload).day, '2026-12-03');
  assert.equal(JSON.parse(payload).total, 1);
  await assert.rejects(() => reserve({ 'x-forwarded-for': '192.0.2.1' }), /Missing Vercel visitor address/);
});

test('single-record API uses Sol medium and streams only public answer events', async () => {
  const handler = assistantApi({ live: true, apiKey: 'fixture', send: async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const payload = JSON.parse(options.body);
    assert.equal(payload.model, 'gpt-6.2-sol');
    assert.deepEqual(payload.reasoning, { effort: 'medium' });
    assert.equal(payload.store, false);
    assert.equal(payload.stream, true);
    const { recordId, ...material } = question.sources[0];
    assert.deepEqual(JSON.parse(payload.input), { ...question, sources: [{ number: 1, ...material }] });
    const events = [
      { type: 'response.reasoning_summary_text.delta', delta: 'internal' },
      { type: 'response.output_text.delta', delta: 'Две ' },
      { type: 'response.output_text.delta', delta: 'недели.' },
      { type: 'response.completed' },
    ];
    const bytes = Buffer.from(events.map(event => `data: ${JSON.stringify(event)}\r\n\r\n`).join(''));
    const russian = bytes.indexOf(Buffer.from('Д')) + 1;
    return new Response(Readable.toWeb(Readable.from([bytes.subarray(0, russian), bytes.subarray(russian)])), {
      headers: { 'content-type': 'text/event-stream' },
    });
  } });
  const res = await call(handler, 'answer', JSON.stringify(question), 'application/json');
  assert.equal(res.status, 200);
  assert.deepEqual(res.output.trim().split('\n').map(JSON.parse), [
    { type: 'delta', text: 'Две ' }, { type: 'delta', text: 'недели.' }, { type: 'done', recordIds: ['team-sync'] },
  ]);
});

test('multi-record API resolves a split source marker only to provided records', async () => {
  const selected = [...question.sources, { recordId: 'supplier-deadline', title: 'Сроки поставки', material: 'transcript', text: 'Поставку перенесли на пятницу.' }];
  const handler = assistantApi({ live: true, apiKey: 'fixture', send: async (_url, options) => {
    const payload = JSON.parse(options.body);
    assert.match(payload.instructions, /\[\[sources:/);
    assert.deepEqual(JSON.parse(payload.input).sources, selected.map(({ recordId, ...source }, index) => ({ number: index + 1, ...source })));
    const events = [
      { type: 'response.output_text.delta', delta: 'Пилот продлится ' },
      { type: 'response.output_text.delta', delta: 'две недели.\n[[sou' },
      { type: 'response.output_text.delta', delta: 'rces:1,999,1]]' },
      { type: 'response.completed' },
    ];
    return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), {
      headers: { 'content-type': 'text/event-stream' },
    });
  } });
  const res = await call(handler, 'answer', JSON.stringify({ ...question, sources: selected }), 'application/json');
  assert.equal(res.status, 200);
  const events = res.output.trim().split('\n').map(JSON.parse);
  assert.equal(events.filter(event => event.type === 'delta').map(event => event.text).join(''), 'Пилот продлится две недели.');
  assert.deepEqual(events.at(-1), { type: 'done', recordIds: ['team-sync'] });
});

test('empty source selection cannot make a provider request', async () => {
  const handler = assistantApi({ live: true, apiKey: 'fixture', send: () => assert.fail('Unexpected provider call') });
  const res = await call(handler, 'answer', JSON.stringify({ ...question, sources: [] }), 'application/json');
  assert.equal(res.status, 400);
});

test('dictation supplies bounded audio to the speech endpoint and returns only text', async () => {
  const handler = assistantApi({ live: true, apiKey: 'fixture', send: async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/audio/transcriptions');
    assert.equal(options.body.get('model'), 'gpt-transcribe');
    assert.deepEqual(options.body.getAll('languages[]'), ['ru']);
    assert.equal(options.body.has('language'), false);
    assert.equal(options.body.get('file').name, 'dictation.webm');
    return Response.json({ text: ' Две недели. ' });
  } });
  const res = await call(handler, 'transcribe', 'audio fixture', 'audio/webm;codecs=opus');
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(res.output), { transcript: 'Две недели.' });
});

test('speaker recognition sends the whole WAV and returns labeled turns', async () => {
  const audio = Buffer.alloc(2_500_000);
  const handler = assistantApi({ live: true, apiKey: 'fixture', send: async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/audio/transcriptions');
    assert.equal(options.body.get('model'), 'gpt-4o-transcribe-diarize');
    assert.equal(options.body.get('response_format'), 'diarized_json');
    assert.equal(options.body.get('chunking_strategy'), 'auto');
    assert.equal(options.body.has('timestamp_granularities[]'), false);
    assert.equal(options.body.get('file').size, audio.length);
    return Response.json({ segments: [
      { speaker: 'B', text: 'Во вторник.', start: 5.3, end: 6.1 },
      { speaker: 'A', text: ' Когда встречаемся? ', start: 2, end: 5 },
      { speaker: 'B', text: 'Недопустимый диапазон', start: 8, end: 7 },
    ] });
  } });
  const res = await call(handler, 'transcribe?diarization=1', audio, 'audio/wav');
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(res.output), { turns: [
    { speaker: 'A', text: 'Когда встречаемся?', start: 2, end: 5 },
    { speaker: 'B', text: 'Во вторник.', start: 5.3, end: 6.1 },
  ] });
});

test('recording transcription maps provider word times to the visible transcript', async () => {
  const handler = assistantApi({ live: true, apiKey: 'fixture', send: async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/audio/transcriptions');
    assert.equal(options.body.get('model'), 'whisper-1');
    assert.equal(options.body.get('language'), 'ru');
    assert.equal(options.body.get('response_format'), 'verbose_json');
    assert.deepEqual(options.body.getAll('timestamp_granularities[]'), ['word']);
    return Response.json({
      text: ' «Две, две недели». ',
      words: [
        { word: 'две', start: 0.1, end: 0.2 },
        { word: 'две', start: 0.25, end: 0.45 },
        { word: 'недели', start: 0.6, end: 0.9 },
      ],
    });
  } });
  const res = await call(handler, 'transcribe?timestamps=word', 'audio fixture', 'audio/wav');
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(res.output), { transcript: '«Две, две недели».', words: [
    { from: 1, to: 4, start: 0.1, end: 0.2 },
    { from: 6, to: 9, start: 0.25, end: 0.45 },
    { from: 10, to: 16, start: 0.6, end: 0.9 },
  ] });
});

test('recording transcription returns text on a vocabulary mismatch or unavailable timing model', async () => {
  const mismatch = assistantApi({ live: true, apiKey: 'fixture', send: async () => Response.json({
    text: 'Две недели.', words: [{ word: 'Три', start: 0.1, end: 0.2 }, { word: 'недели', start: 0.3, end: 0.4 }],
  }) });
  const res = await call(mismatch, 'transcribe?timestamps=word', 'audio fixture', 'audio/wav');
  assert.deepEqual(JSON.parse(res.output), { transcript: 'Две недели.' });

  const models = [];
  const unavailable = assistantApi({ live: true, apiKey: 'fixture', send: async (_url, options) => {
    const model = options.body.get('model');
    models.push(model);
    return model === 'whisper-1' ? Response.json({ error: { code: 'model_not_found' } }, { status: 404 })
      : Response.json({ text: 'Две недели.' });
  } });
  const plain = await call(unavailable, 'transcribe?timestamps=word', 'audio fixture', 'audio/wav');
  assert.equal(plain.status, 200);
  assert.deepEqual(JSON.parse(plain.output), { transcript: 'Две недели.' });
  assert.deepEqual(models, ['whisper-1', 'gpt-transcribe']);
});

test('disabled or cross-origin requests never call the provider', async () => {
  const send = async () => assert.fail('Provider must not be called');
  const body = JSON.stringify(question);
  const disabled = await call(assistantApi({ live: true, send }), 'answer', body, 'application/json');
  assert.equal(disabled.status, 503);
  const denied = await call(assistantApi({ live: true, apiKey: 'fixture', send }), 'answer', body, 'application/json', 'https://example.org');
  assert.equal(denied.status, 403);
});

test('OpenAI connection error logs a transport cause and correlates the local and upstream request headers', async () => {
  const apiKey = 'sk-fixture-do-not-log';
  const reports = [];
  let requestId;
  const handler = assistantApi({ live: true, apiKey, reportError: entry => reports.push(entry), send: async (_url, options) => {
    requestId = options.headers['X-Client-Request-Id'];
    throw new TypeError(`fetch failed for ${apiKey}: ${question.question}`, { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } });
  } });
  const res = await call(handler, 'answer', JSON.stringify(question), 'application/json');
  assert.equal(res.status, 502);
  assert.match(requestId, /^[0-9a-f-]{36}$/);
  assert.equal(res.headers.get('x-request-id'), requestId);
  assert.equal(reports.length, 1);
  const { time, elapsedMs, ...report } = reports[0];
  assert.match(time, /^\d{4}-\d{2}-\d{2}T/);
  assert.ok(elapsedMs >= 0);
  assert.deepEqual(report, {
    event: 'thesis.assistant.openai_error', requestId, operation: 'answer', stage: 'openai_request',
    reason: 'transport_error', transportCode: 'UND_ERR_CONNECT_TIMEOUT', httpStatus: 502,
  });
});

test('OpenAI HTTP failure records only allowlisted provider metadata and writes a private JSON line', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'thesis-openai-log-test-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const log = join(temp, 'logs', 'openai-errors.jsonl');
  t.mock.method(console, 'error', () => undefined);
  const requestId = 'req_1702f516ca4a4658bd53874a17f03d1a';
  const apiKey = 'sk-fixture-do-not-log';
  const handler = assistantApi({ live: true, apiKey, reportError: entry => writeOpenAIError(entry, log), send: async () => (
    Response.json({ error: { code: 'insufficient_quota', message: `Reflected ${apiKey} and private audio text` } }, {
      status: 429, headers: { 'x-request-id': requestId },
    })
  ) });
  const res = await call(handler, 'transcribe', 'audio secret', 'audio/webm');
  assert.equal(res.status, 429);
  const line = readFileSync(log, 'utf8');
  assert.equal(line.trim().split('\n').length, 1);
  assert.doesNotMatch(line, /sk-fixture|private audio text|audio secret/);
  const entry = JSON.parse(line);
  assert.equal(entry.requestId, res.headers.get('x-request-id'));
  assert.equal(entry.openaiRequestId, requestId);
  assert.equal(entry.openaiStatus, 429);
  assert.equal(entry.operation, 'transcribe');
  assert.equal(entry.stage, 'openai_http');
  assert.equal(entry.reason, 'openai_http_error');
  assert.equal(entry.openaiErrorCode, 'insufficient_quota');
  assert.equal(statSync(log).mode & 0o777, 0o600);
});

test('malformed OpenAI stream logs its stage and both IDs without the malformed payload', async () => {
  const reports = [];
  const openaiRequestId = 'req_42fa28388af8468c98906ce6915000bd';
  const handler = assistantApi({ live: true, apiKey: 'fixture', reportError: entry => reports.push(entry), send: async () => (
    new Response('data: malformed private dialogue\n\n', {
      headers: { 'content-type': 'text/event-stream', 'x-request-id': openaiRequestId },
    })
  ) });
  const res = await call(handler, 'answer', JSON.stringify(question), 'application/json');
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(res.output).type, 'error');
  assert.equal(reports.length, 1);
  assert.equal(reports[0].requestId, res.headers.get('x-request-id'));
  assert.equal(reports[0].openaiRequestId, openaiRequestId);
  assert.equal(reports[0].stage, 'response_stream');
  assert.equal(reports[0].reason, 'invalid_stream_event');
  assert.doesNotMatch(JSON.stringify(reports), /private dialogue/);
});
