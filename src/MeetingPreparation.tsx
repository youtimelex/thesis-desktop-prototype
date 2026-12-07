import { useEffect, useMemo, useState } from 'react';
import {
  Button, Item, ItemActions, ItemContent, ItemDescription, ItemFooter, ItemTitle,
  Collapsible, CollapsibleContent, CollapsibleTrigger, MarkerContent,
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from '@vini-ds/ui';
import { generateMeetingBrief, type MeetingBrief } from './assistantApi.ts';
import { preparationSources } from './assistantContext.ts';
import { dateLabel, scopeRecords, sourceSnapshot } from './model.ts';
import { useNav } from './navigation.tsx';
import { useStore } from './store.tsx';
import { Icon } from './ui.tsx';

type Props = { meetingTitle: string; startsAt: string; areaId: string };
type Result = { key: string; brief?: MeetingBrief; error?: string };

const pluralRules = new Intl.PluralRules('ru');
const waitingLabel = 'Ассистент готовит сводку…';

function countLabel(count: number, one: string, few: string, many: string) {
  const form = pluralRules.select(count);
  return `${count} ${form === 'one' ? one : form === 'few' ? few : many}`;
}

export function MeetingPreparation({ meetingTitle, startsAt, areaId }: Props) {
  const { go } = useNav();
  const { state, preparationCache, expandedPreparation } = useStore();
  const sources = useMemo(() => {
    if (!state.authenticated) return [];
    const cutoff = Math.min(Date.now(), Date.parse(startsAt));
    const records = scopeRecords(state, { mode: 'auto', areaId, recordIds: [] })
      .filter(record => Date.parse(record.createdAt) < cutoff)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const candidates = records.flatMap(record => {
      const snapshot = sourceSnapshot(record);
      return snapshot && !snapshot.notice ? [{ ...snapshot, createdAt: record.createdAt }] : [];
    });
    return preparationSources(candidates, meetingTitle);
  }, [state, areaId, meetingTitle, startsAt]);
  const body = useMemo(() => JSON.stringify({ meetingTitle, startsAt, sources }), [meetingTitle, startsAt, sources]);
  const meetingKey = JSON.stringify([state.server?.address, areaId, meetingTitle, startsAt]);
  const key = meetingKey + body;
  const online = state.settings.network !== 'offline';
  const [result, setResult] = useState<Result>();
  const [attempt, setAttempt] = useState(0);
  const [openMeeting, setOpenMeeting] = useState(expandedPreparation.current);
  const open = openMeeting === meetingKey;
  const setOpen = (next: boolean) => {
    const expanded = next ? meetingKey : null;
    expandedPreparation.current = expanded;
    setOpenMeeting(expanded);
  };
  const cached = preparationCache.current?.key === key ? preparationCache.current.brief : undefined;
  const current = result?.key === key ? result : undefined;
  const brief = cached ?? current?.brief;

  useEffect(() => {
    if (!sources.length || !online || preparationCache.current?.key === key) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const brief = await generateMeetingBrief(body, controller.signal);
        if (!controller.signal.aborted) {
          preparationCache.current = { key, brief };
          setResult({ key, brief });
        }
      } catch (error) {
        if (!controller.signal.aborted) setResult({ key, error: error instanceof Error ? error.message : 'Не удалось подготовить встречу.' });
      }
    }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [key, body, sources.length, online, preparationCache, attempt]);

  const groups = [
    { title: 'Решения', points: brief?.decisions ?? [] },
    { title: 'Открытые вопросы', points: brief?.questions ?? [] },
  ].map(group => ({ ...group, points: group.points.flatMap(point => {
    const source = sources.find(item => item.recordId === point.recordId);
    return source ? [{ text: point.text, source }] : [];
  }) }));
  const [decisions, questions] = groups.map(group => group.points.length);
  const hasDetails = decisions + questions > 0;
  const expanded = hasDetails && open;
  const error = sources.length && online && !brief ? current?.error : undefined;
  const loading = sources.length > 0 && online && !brief && !error;
  let detailLabel;
  if (!sources.length) detailLabel = 'Нет прошлых записей';
  else if (hasDetails) {
    detailLabel = [
      decisions && countLabel(decisions, 'решение', 'решения', 'решений'),
      questions && countLabel(questions, 'открытый вопрос', 'открытых вопроса', 'открытых вопросов'),
    ].filter(Boolean).join(' · ');
  } else if (brief) detailLabel = 'Решений и открытых вопросов не найдено';
  else if (!online) detailLabel = 'Для подготовки нужно подключение к сети';

  const row = <>
    <span className="row-source row-source--accent"><Icon name="sparkle" size={19} /></span>
    <ItemContent>
      <ItemTitle id="preparation-heading" role={hasDetails ? undefined : 'heading'} aria-level={hasDetails ? undefined : 3}>
        К встрече «{meetingTitle}»
      </ItemTitle>
      <ItemDescription id="preparation-description">
        <time dateTime={startsAt}>{dateLabel(startsAt)}</time>
        <span role="status" className={loading ? 'sr-only' : undefined}>
          {loading ? waitingLabel : detailLabel && ` · ${detailLabel}`}
        </span>
      </ItemDescription>
    </ItemContent>
  </>;

  return <Collapsible className={expanded ? 'home-preparation home-preparation--expanded' : 'home-preparation'}
    role="region" aria-labelledby="preparation-heading" open={expanded} onOpenChange={setOpen}>
    {hasDetails ? <h3 className="home-preparation-heading">
      <CollapsibleTrigger
        render={<Item variant={expanded ? 'default' : 'outline'} render={<button type="button" />} />}
        aria-labelledby="preparation-heading"
        aria-describedby="preparation-description">
        {row}
        <ItemActions><Icon name={expanded ? 'up' : 'down'} /></ItemActions>
      </CollapsibleTrigger>
    </h3> : <Item variant="outline">
      {row}
      {loading && <ItemActions className="home-preparation-progress vini-text-desktop-caption-regular-400" aria-hidden="true">
        <MarkerContent shimmer>{waitingLabel}</MarkerContent>
      </ItemActions>}
      {error && <ItemFooter className="home-preparation-error">
        <span role="alert">{error}</span>
        <Button size="400" variant="secondary" onClick={() => { setResult(undefined); setAttempt(value => value + 1); }}>
          Повторить
        </Button>
      </ItemFooter>}
    </Item>}
    {hasDetails && <CollapsibleContent className="home-preparation-panel">
      <TooltipProvider>
        <div className="home-preparation-groups">
          {groups.filter(group => group.points.length).map(({ title, points }) => <div key={title}>
            <h4 className="vini-text-desktop-body-medium-500">{title}</h4>
            <ul>
              {points.map(({ text, source }) => {
                const date = dateLabel(source.createdAt, false);
                return <li key={text} className="vini-text-desktop-body-regular-500">
                  {text}{'\u00a0'}
                  <Tooltip>
                    <TooltipTrigger render={<Button className="home-preparation-source" size="400" variant="text"
                      startIcon="description"
                      aria-label={`Источник для «${text}» — ${source.title}, ${date}`}
                      onClick={event => {
                        event.currentTarget.focus({ preventScroll: true });
                        go({ page: 'record', id: source.recordId, section: source.material ?? 'summary' });
                      }} />} />
                    <TooltipContent>{source.title} · {date}</TooltipContent>
                  </Tooltip>
                </li>;
              })}
            </ul>
          </div>)}
        </div>
      </TooltipProvider>
    </CollapsibleContent>}
  </Collapsible>;
}
