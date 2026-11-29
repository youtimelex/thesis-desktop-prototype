import { Button, Text, type PromptComposerProps } from '@vini-ds/ui';
import { useId, useState, type RefObject } from 'react';
import type { AssistantSkill } from './types.ts';

export const assistantSkills: { id: AssistantSkill; label: string; icon: string }[] = [
  { id: 'summary', label: 'Краткое резюме', icon: 'summarize' },
  { id: 'decisions', label: 'Принятые решения', icon: 'checklist' },
  { id: 'next-steps', label: 'Следующие шаги', icon: 'arrow_forward' },
];

type DraftOption = { label: string; icon: string } & (
  { kind: 'skill'; id: AssistantSkill } | { kind: 'record'; id: string }
);
type Selection = { start: number; end: number };

export function useAssistantDraftTools({ draft, records, input, onChoose }: {
  draft: string;
  records: readonly { id: string; title: string }[];
  input: RefObject<HTMLTextAreaElement>;
  onChoose: (option: DraftOption, draft: string) => void;
}) {
  const listId = useId();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState('');
  const caret = selection?.start ?? 0;
  const before = draft.slice(0, caret);
  const match = selection && selection.end === caret
    ? /(?:^|\n)(\/[\p{L}\p{N}-]*)$/u.exec(before) ?? /(?:^|\s)(@[^\n@]{0,80})$/u.exec(before)
    : null;
  const trigger = match?.[1];
  const triggerKey = trigger ? `${caret}:${trigger}` : '';
  const token = triggerKey !== dismissed ? trigger : undefined;
  const isCommand = token?.startsWith('/') ?? false;
  const query = token?.slice(1).trim().toLocaleLowerCase('ru-RU') ?? '';
  const options: DraftOption[] = token ? (isCommand
    ? assistantSkills.filter(skill => `${skill.id} ${skill.label}`.toLocaleLowerCase('ru-RU').includes(query)).map(skill => ({ ...skill, kind: 'skill' }))
    : records.filter(record => record.title.toLocaleLowerCase('ru-RU').includes(query)).slice(0, 6).map(record => ({ kind: 'record', id: record.id, label: record.title, icon: 'description' }))) : [];
  const activeIndex = Math.min(active, Math.max(0, options.length - 1));
  const hasOptions = options.length > 0;

  const choose = (option: DraftOption) => {
    if (!token) return;
    const start = caret - token.length;
    const suffix = /^[\p{L}\p{N}_-]*/u.exec(draft.slice(caret))?.[0] ?? '';
    const replacement = option.kind === 'record' ? `«${option.label}» ` : '';
    onChoose(option, `${draft.slice(0, start)}${replacement}${draft.slice(caret + suffix.length)}`);
    setSelection(null);
    requestAnimationFrame(() => {
      input.current?.focus({ preventScroll: true });
      input.current?.setSelectionRange(start + replacement.length, start + replacement.length);
    });
  };

  const updateSelection = (element: HTMLTextAreaElement) => {
    const { selectionStart: start, selectionEnd: end } = element;
    setSelection(current => current?.start === start && current.end === end ? current : { start, end });
  };

  const textareaProps: PromptComposerProps['textareaProps'] = {
    onChange: event => { setDismissed(''); setActive(0); updateSelection(event.currentTarget); },
    onSelect: event => updateSelection(event.currentTarget),
    onFocus: event => { setDismissed(''); setActive(0); updateSelection(event.currentTarget); },
    onBlur: () => setSelection(null),
    'aria-autocomplete': 'list',
    'aria-controls': hasOptions ? listId : undefined,
    'aria-activedescendant': hasOptions ? `${listId}-${activeIndex}` : undefined,
    onKeyDown: event => {
      if (!token || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setDismissed(triggerKey);
      } else if (hasOptions && !event.shiftKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        const next = (activeIndex + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length;
        setActive(next);
        const list = input.current?.ownerDocument.getElementById(listId);
        const option = input.current?.ownerDocument.getElementById(`${listId}-${next}`);
        if (list && option) {
          const top = list.getBoundingClientRect().top + list.clientTop;
          const bottom = top + list.clientHeight;
          const bounds = option.getBoundingClientRect();
          if (bounds.top < top) list.scrollTop += bounds.top - top;
          else if (bounds.bottom > bottom) list.scrollTop += bounds.bottom - bottom;
        }
      } else if (!event.shiftKey && (event.key === 'Enter' || (event.key === 'Tab' && hasOptions))) {
        event.preventDefault();
        if (hasOptions) choose(options[activeIndex]);
      }
    },
  };

  const suggestions = token && <div className="composer-suggestions">
    <Text as="p" token="desktop/caption/regular/500">{isCommand ? 'Навыки' : 'Записи в контексте'}</Text>
    {hasOptions ? <div id={listId} role="listbox" aria-label={isCommand ? 'Навыки' : 'Записи в контексте'}>
      {options.map((option, index) => <Button key={option.id} id={`${listId}-${index}`} type="button" size="500"
        role="option" aria-selected={index === activeIndex} tabIndex={-1}
        variant={index === activeIndex ? 'secondary' : 'pseudo'} startIcon={option.icon}
        onPointerDown={event => event.preventDefault()} onPointerMove={event => { if (event.pointerType === 'mouse') setActive(index); }}
        onClick={() => choose(option)}>{option.label}</Button>)}
    </div> : <Text as="p" token="desktop/caption/regular/400">{isCommand ? 'Навыки не найдены' : 'Записи не найдены'}</Text>}
  </div>;

  return { textareaProps, suggestions, open: Boolean(token) };
}
