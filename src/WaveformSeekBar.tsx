import { VoiceNoteWaveform } from '@vini-ds/ui';
import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { formatTime } from './model.ts';
import type { MediaClock } from './playback.tsx';

type Props = {
  peaks: Float32Array;
  duration: number;
  position: number;
  playing: boolean;
  readMediaTime: () => number | undefined;
  mediaClock: MediaClock;
  onSeek: (position: number) => void;
  onScrub: (position: number | undefined) => void;
};

export function WaveformSeekBar({ peaks, duration, position, playing, readMediaTime, mediaClock, onSeek, onScrub }: Props) {
  const confirmed = useSyncExternalStore(mediaClock.subscribe, mediaClock.getPosition, () => position) ?? position;
  const amplitudes = useMemo(() => Array.from(peaks), [peaks]);
  const [preview, setPreview] = useState<number>();
  const frozenPosition = useRef<number>();

  function showPreview(next: number | undefined) {
    setPreview(next);
    if (next === undefined || !playing) {
      frozenPosition.current = undefined;
      onScrub(next);
      return;
    }
    // Keep the current word visible while the audio continues under the dragged slider.
    frozenPosition.current ??= readMediaTime() ?? confirmed;
    onScrub(frozenPosition.current);
  }

  return <div className="player-timeline">
    <span>{formatTime(preview ?? confirmed)}</span>
    <div className="player-progress player-progress--waveform">
      <VoiceNoteWaveform
        duration={duration}
        position={confirmed}
        peaks={amplitudes}
        seekLabel="Позиция воспроизведения"
        getAriaValueText={(current, total) => `${formatTime(current)} из ${formatTime(total)}`}
        onSeek={onSeek}
        onScrub={showPreview}
      />
    </div>
    <span>{formatTime(duration)}</span>
  </div>;
}
