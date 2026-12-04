import { Fragment, memo, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { TranscriptMatch } from './model.ts';
import type { Segment, TranscriptWord } from './types.ts';

type Props = {
  segment: Segment;
  word?: TranscriptWord;
  matches?: TranscriptMatch[];
  currentMatch?: TranscriptMatch;
  seekDuration: number;
};

export const TranscriptText = memo(function TranscriptText({ segment, word, matches, currentMatch, seekDuration }: Props) {
  const [focusOffset, setFocusOffset] = useState(0);
  const { text } = segment;
  const highlights = matches ?? (word ? [{ start: word.from, end: word.to }] : []);
  const ranges = segment.words?.length ? segment.words : [{ from: 0, to: text.length, start: segment.start }];
  const cues = seekDuration ? ranges.filter(cue =>
    cue.start >= 0 && cue.start < seekDuration && cue.from >= 0 && cue.from < cue.to && cue.to <= text.length,
  ) : [];
  const tabStop = cues.find(cue => cue.from === focusOffset) ?? cues[0];

  function moveFocus(event: KeyboardEvent<HTMLParagraphElement>) {
    const { target, key } = event;
    if (!(target instanceof HTMLButtonElement) || (key !== 'ArrowLeft' && key !== 'ArrowRight')) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
    const forward = (key === 'ArrowRight') !== (getComputedStyle(target).direction === 'rtl');
    const next = buttons[buttons.indexOf(target) + (forward ? 1 : -1)];
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  // Split marks where necessary so a search match can cross word buttons.
  let highlightIndex = 0;
  function renderRange(start: number, end: number): ReactNode {
    if (start >= end) return null;
    const content: ReactNode[] = [];
    let offset = start;
    for (; highlightIndex < highlights.length; highlightIndex++) {
      const highlight = highlights[highlightIndex];
      if (highlight.start >= end) break;
      if (highlight.end <= offset) continue;
      const markStart = Math.max(offset, highlight.start);
      const markEnd = Math.min(end, highlight.end);
      content.push(text.slice(offset, markStart));
      const currentSearchMatch = highlight === currentMatch;
      content.push(<mark key={markStart} className={!matches || currentSearchMatch ? 'is-current' : undefined}
        data-current-match={currentSearchMatch ? 'true' : undefined} aria-current={currentSearchMatch || undefined}>
        {text.slice(markStart, markEnd)}
      </mark>);
      offset = markEnd;
      if (highlight.end > end) break;
    }
    content.push(text.slice(offset, end));
    return content;
  }

  let offset = 0;
  return <p onKeyDown={moveFocus}>
    {cues.map(cue => {
      if (cue.from < offset) return null;
      const before = renderRange(offset, cue.from);
      const label = renderRange(cue.from, cue.to);
      offset = cue.to;
      return <Fragment key={cue.from}>
        {before}
        <button type="button" className="transcript-seek" data-transcript-seek={cue.start}
          tabIndex={cue === tabStop ? 0 : -1}
          aria-current={cue === word || undefined}
          onFocus={() => setFocusOffset(cue.from)}>{label}</button>
      </Fragment>;
    })}
    {renderRange(offset, text.length)}
  </p>;
});
