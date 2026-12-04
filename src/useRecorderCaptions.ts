import { useEffect, useState } from 'react';
import type { RecorderAudio } from './useRecorderCapture.ts';

type Caption = { id: string; text: string; complete: boolean };
type CaptionState = { start: number; lines: Caption[] };
type CaptionEvent = { type: 'ready' | 'unavailable' }
  | { type: 'committed'; id: string }
  | { type: 'delta' | 'completed'; id: string; text: string };

export function useRecorderCaptions(audio: RecorderAudio | undefined, base?: string) {
  const [captions, setCaptions] = useState<CaptionState>();

  useEffect(() => {
    setCaptions(undefined);
    if (!base || !audio) return;
    const local = base.startsWith('/');
    const endpoint = new URL(local ? `${base}/recorder-realtime` : '/api/recorder-realtime', new URL(base, location.href));
    endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(endpoint);
    const queue: ArrayBuffer[] = [];
    let bufferedBytes = 0;
    let start: number | undefined;
    let ready = false;
    let finishing = false;
    let cancelled = false;
    function fallback() {
      if (cancelled) return;
      cancelled = true;
      queue.length = 0;
      setCaptions(undefined);
      socket.close();
    }
    const unsubscribe = audio.subscribe({
      append(block) {
        if (cancelled) return;
        start ??= block.start;
        if (ready && socket.readyState === WebSocket.OPEN) {
          if (socket.bufferedAmount > 384_000) return fallback();
          socket.send(block.pcm);
        } else {
          bufferedBytes += block.pcm.byteLength;
          if (bufferedBytes > 384_000) return fallback();
          queue.push(block.pcm);
        }
      },
      finish() {
        finishing = true;
        if (ready && socket.readyState === WebSocket.OPEN) socket.send('finish');
      },
    });

    socket.onmessage = message => {
      if (cancelled) return;
      const event: CaptionEvent = JSON.parse(message.data);
      if (event.type === 'ready') {
        ready = true;
        for (const pcm of queue.splice(0)) socket.send(pcm);
        if (finishing) socket.send('finish');
        return;
      }
      if (event.type === 'unavailable') return fallback();
      const firstSample = start;
      if (firstSample === undefined || !('id' in event)) return;
      setCaptions(current => {
        const lines = [...(current?.lines ?? [])];
        const index = lines.findIndex(line => line.id === event.id);
        const line = lines[index] ? { ...lines[index] } : { id: event.id, text: '', complete: false };
        if (line.complete) return current;
        if (event.type === 'completed') {
          line.text = event.text;
          line.complete = true;
        } else if (event.type === 'delta') {
          line.text += event.text;
        }
        if (index < 0) lines.push(line);
        else lines[index] = line;
        return { start: firstSample, lines };
      });
    };
    socket.onerror = fallback;
    socket.onclose = () => { if (!finishing) fallback(); };
    return () => {
      cancelled = true;
      unsubscribe();
      socket.close();
    };
  }, [audio, base]);

  return captions;
}
