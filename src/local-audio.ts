export const captureSampleRate = 24_000;
const bytesPerSecond = captureSampleRate * 2;
const preview = () => new URLSearchParams(location.search).get('preview') === '1';
const assetKey = (id: string) => `${preview() ? 'preview' : 'regular'}:${id}`;
export const audioLockName = (id: string) => `thesis-dictaphone:${assetKey(id)}`;
let connection: Promise<IDBDatabase> | undefined;

function openAudio() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('thesis-dictaphone', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('audio', { autoIncrement: true }).createIndex('asset', 'asset');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error: unknown) => {
    connection = undefined;
    throw error;
  });
  return connection;
}

function committed(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Audio storage was interrupted'));
  });
}

async function chunksFor(id: string) {
  const db = await openAudio();
  const transaction = db.transaction('audio', 'readonly');
  const request = transaction.objectStore('audio').index('asset').getAll(assetKey(id));
  await committed(transaction);
  return (request.result as { bytes: Blob }[]).map(chunk => chunk.bytes);
}

export async function appendLocalAudio(id: string, pcm: ArrayBuffer) {
  const db = await openAudio();
  const transaction = db.transaction('audio', 'readwrite');
  transaction.objectStore('audio').add({ asset: assetKey(id), bytes: new Blob([pcm]) });
  await committed(transaction);
}

async function deleteChunks(id: string) {
  const db = await openAudio();
  const transaction = db.transaction('audio', 'readwrite');
  const store = transaction.objectStore('audio');
  const keys = store.index('asset').getAllKeys(assetKey(id));
  keys.onsuccess = () => keys.result.forEach(key => store.delete(key));
  await committed(transaction);
}

export async function deleteLocalAudio(id: string) {
  if (!navigator.locks) return deleteChunks(id);
  return navigator.locks.request(audioLockName(id), { ifAvailable: true }, lock => {
    if (!lock) throw new Error('Сначала завершите запись в другой вкладке.');
    return deleteChunks(id);
  });
}

export async function localAudioDuration(id: string) {
  return (await chunksFor(id)).reduce((size, chunk) => size + chunk.size, 0) / bytesPerSecond;
}

export async function readLocalAudio(id: string) {
  const pcm = new Blob(await chunksFor(id));
  return pcm.size ? { blob: wav(pcm), readPeaks: (signal: AbortSignal) => pcmPeaks(pcm, signal) } : null;
}

async function pcmPeaks(pcm: Blob, signal: AbortSignal) {
  const sampleCount = Math.floor(pcm.size / 2);
  const peaks = new Float32Array(Math.min(sampleCount, 512));
  const blockBytes = 256 * 1024;
  let max = 0;

  for (let offset = 0; offset < sampleCount * 2; offset += blockBytes) {
    signal.throwIfAborted();
    const block = new DataView(await pcm.slice(offset, offset + blockBytes).arrayBuffer());
    signal.throwIfAborted();
    for (let byte = 0; byte + 1 < block.byteLength; byte += 2) {
      const bin = Math.floor((offset + byte) * peaks.length / (sampleCount * 2));
      const amplitude = Math.abs(block.getInt16(byte, true)) / 32768;
      peaks[bin] = Math.max(peaks[bin], amplitude);
      max = Math.max(max, amplitude);
    }
  }

  const referenceLevel = Math.max(0.08, max);
  return peaks.map(amplitude => amplitude / referenceLevel);
}

// A live request covers at most six seconds of already committed microphone audio.
export const livePartSeconds = 6;
export const compactPartSeconds = 120;
const compactSampleRate = 16_000;

export async function readNextLivePart(id: string, skipChunks: number, partSeconds = livePartSeconds) {
  const db = await openAudio();
  const transaction = db.transaction('audio', 'readonly');
  const cursor = transaction.objectStore('audio').index('asset').openCursor(assetKey(id));
  const blocks: Blob[] = [];
  let size = 0;
  cursor.onsuccess = () => {
    const entry = cursor.result;
    if (!entry) return;
    if (skipChunks) {
      entry.advance(skipChunks);
      skipChunks = 0;
      return;
    }
    const block: Blob = entry.value.bytes;
    blocks.push(block);
    size += block.size;
    if (size < partSeconds * bytesPerSecond) entry.continue();
  };
  await committed(transaction);
  if (!blocks.length) return;

  const pcm = new Blob(blocks);
  const samples = new Int16Array(await pcm.arrayBuffer());
  // Prefer a quiet join near the end of a phrase over splitting a spoken word.
  let end = 0;
  let count = 0;
  for (const block of blocks) {
    end += block.size;
    count++;
    if (end < (partSeconds - 2) * bytesPerSecond) continue;
    const edge = end / 2;
    if (samples.subarray(edge - captureSampleRate / 16, edge).every(value => Math.abs(value) < 90)) break;
  }
  const silent = samples.subarray(0, end / 2).every(value => value === 0);
  const part = pcm.slice(0, end);
  const audio = partSeconds === compactPartSeconds && !silent ? await compactWav(part) : wav(part);
  return { audio, seconds: end / bytesPerSecond, chunks: count, silent };
}

export async function readAudioParts(id: string, startSeconds = 0, segments: readonly { start: number; end: number }[] = [], compact = false) {
  const pcm = new Blob(await chunksFor(id));
  const partBytes = (compact ? compactPartSeconds : 40) * bytesPerSecond;
  const parts = [];
  let offset = Math.round(startSeconds * captureSampleRate) * 2;
  if (offset > pcm.size) throw new Error('Сохранённое аудио неполное. Проверьте хранилище браузера.');
  while (offset < pcm.size) {
    let end = Math.min(offset + partBytes, pcm.size);
    // Word alignment should see entire utterances, including those created live.
    const crossing = segments.find(segment => segment.start * bytesPerSecond > offset + 1
      && segment.start * bytesPerSecond < end - 1 && segment.end * bytesPerSecond > end + 1);
    if (crossing) end = Math.round(crossing.start * captureSampleRate) * 2;
    const part = pcm.slice(offset, end);
    const audio = compact ? await compactWav(part) : wav(part);
    parts.push({ audio, start: offset / bytesPerSecond, end: end / bytesPerSecond });
    offset = end;
  }
  return parts;
}

async function compactWav(pcm: Blob) {
  const samples = new Int16Array(await pcm.arrayBuffer());
  const length = Math.ceil(samples.length * compactSampleRate / captureSampleRate);
  const context = new OfflineAudioContext(1, length, compactSampleRate);
  const buffer = context.createBuffer(1, samples.length, captureSampleRate);
  const input = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index++) input[index] = samples[index] / 32768;
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  const rendered = (await context.startRendering()).getChannelData(0);
  const output = new DataView(new ArrayBuffer(rendered.length * 2));
  for (let index = 0; index < rendered.length; index++) {
    const sample = Math.max(-32768, Math.min(32767, Math.round(rendered[index] * 32768)));
    output.setInt16(index * 2, sample, true);
  }
  return wav(new Blob([output.buffer]), compactSampleRate);
}

function wav(pcm: Blob, sampleRate = captureSampleRate) {
  const size = pcm.size;
  if (size > 0xffffffff - 36) throw new Error('Audio exceeds WAV size');
  const header = new DataView(new ArrayBuffer(44));
  header.setUint32(0, 0x52494646); // RIFF
  header.setUint32(4, size + 36, true);
  header.setUint32(8, 0x57415645); // WAVE
  header.setUint32(12, 0x666d7420); // fmt
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true); // PCM
  header.setUint16(22, 1, true); // mono
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  header.setUint32(36, 0x64617461); // data
  header.setUint32(40, size, true);
  return new Blob([header.buffer, pcm], { type: 'audio/wav' });
}
