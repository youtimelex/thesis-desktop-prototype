/*
 * Signal sampling adapted from ElevenLabs UI LiveWaveform.
 * https://github.com/elevenlabs/ui/blob/main/apps/www/registry/elevenlabs-ui/ui/live-waveform.tsx
 *
 * MIT License
 *
 * Copyright (c) 2025 Eleven Labs Inc.
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import { LiveWaveform } from '@vini-ds/ui';
import { useEffect, useState } from 'react';
import { waveformHistorySize, waveformLevel } from './microphone.ts';

const updateInterval = 30;

export function RecorderWaveform({ analyser, empty }: { analyser?: AnalyserNode; empty: boolean }) {
  const [levels, setLevels] = useState<number[]>([]);

  // Resume creates a new analyser. Only a cleared draft starts a new history.
  useEffect(() => {
    if (empty) setLevels([]);
  }, [empty]);

  useEffect(() => {
    if (!analyser) return;
    const samples = new Float32Array(analyser.fftSize);
    let lastUpdate = 0;
    const measure = (now: number) => {
      if (now - lastUpdate >= updateInterval && analyser.context.state === 'running') {
        lastUpdate = now;
        analyser.getFloatTimeDomainData(samples);
        const energy = samples.reduce((sum, sample) => sum + sample * sample, 0);
        const level = waveformLevel(Math.sqrt(energy / samples.length));
        setLevels(previous => [...previous.slice(1 - waveformHistorySize), level]);
      }
      frame = requestAnimationFrame(measure);
    };
    let frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [analyser]);

  return <LiveWaveform active={Boolean(analyser) || levels.length > 0} samples={levels} mode="scrolling" size="sm" color="accent" />;
}
