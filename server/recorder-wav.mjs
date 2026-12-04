// The recorder sends a canonical mono PCM16 WAV. Leave other WAV layouts to the provider.
function pcmSampleRate(wav) {
  if (wav.length < 46 || wav.toString('ascii', 0, 4) !== 'RIFF'
    || wav.toString('ascii', 8, 16) !== 'WAVEfmt ' || wav.readUInt32LE(16) !== 16
    || wav.readUInt16LE(20) !== 1 || wav.readUInt16LE(22) !== 1
    || wav.readUInt16LE(32) !== 2 || wav.readUInt16LE(34) !== 16
    || wav.toString('ascii', 36, 40) !== 'data' || wav.readUInt32LE(40) !== wav.length - 44
    || wav.length % 2 !== 0) return;
  const rate = wav.readUInt32LE(24);
  if (rate === 16_000 || rate === 24_000) return rate;
}

export function recorderPhrases(wav, maxParts = Infinity) {
  const rate = pcmSampleRate(wav);
  if (!rate) return [{ audio: wav, start: 0 }];

  const sampleCount = (wav.length - 44) / 2;
  const frameSize = rate / 50;
  const minPause = 2 * rate;
  const padding = Math.round(0.3 * rate);
  // Only cut near-silence. Keep quiet speech, breaths and natural short pauses.
  const quietPeak = 32;
  const ranges = [];
  let speechFound = false;
  let quietStart = 0;
  let keepFrom = 0;
  const keep = end => ranges.push({ start: keepFrom, end });
  for (let frame = 0; frame < sampleCount; frame += frameSize) {
    const end = Math.min(frame + frameSize, sampleCount);
    let quiet = true;
    for (let sample = frame; sample < end; sample++) {
      if (Math.abs(wav.readInt16LE(44 + sample * 2)) <= quietPeak) continue;
      quiet = false;
      break;
    }
    if (quiet) continue;
    if (frame - quietStart >= minPause) {
      if (speechFound) keep(quietStart + padding);
      keepFrom = frame - padding;
    }
    speechFound = true;
    quietStart = end;
  }
  if (speechFound) keep(sampleCount - quietStart >= minPause ? quietStart + padding : sampleCount);

  // Bound provider calls for a public WAV by splitting at its longest pauses.
  if (ranges.length > maxParts) {
    const boundaries = ranges.slice(1).map(({ start }, index) => ({ index, gap: start - ranges[index].end }))
      .sort((a, b) => b.gap - a.gap).slice(0, maxParts - 1);
    const splitAfter = new Set(boundaries.map(({ index }) => index));
    for (let index = ranges.length - 2; index >= 0; index--) {
      if (splitAfter.has(index)) continue;
      ranges[index].end = ranges[index + 1].end;
      ranges.splice(index + 1, 1);
    }
  }
  return ranges.map(({ start, end }) => {
    const duration = (end - start) / rate;
    if (start === 0 && end === sampleCount) return { audio: wav, start: 0, duration };
    const header = Buffer.from(wav.subarray(0, 44));
    const pcm = wav.subarray(44 + start * 2, 44 + end * 2);
    header.writeUInt32LE(36 + pcm.length, 4);
    header.writeUInt32LE(pcm.length, 40);
    return { audio: Buffer.concat([header, pcm]), start: start / rate, duration };
  });
}
