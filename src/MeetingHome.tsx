import { PanelHeader } from './PageHeader.tsx';
import { Fragment, lazy, Suspense, useRef, useState } from 'react';
import { Badge, Button as VButton, ButtonGroup, Empty as VEmpty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle, Item, ItemActions, ItemContent, ItemDescription, ItemHeader, ItemSeparator, ItemTitle, Switch } from '@vini-ds/ui';
import { useStore } from './store.tsx';
import { useNav } from './navigation.tsx';
import { areaName, dateLabel, formatDuration, visibleRecords, statusPresentation, SOURCE_NAMES, meetingLabel } from './model.ts';
import { MeetingPreparation } from './MeetingPreparation.tsx';
import { RecordingAction } from './RecordingAction.tsx';
import { rememberScheduleExamples, scheduleExamplesEnabled } from './demoPreparation.ts';
import { AddMenu, RecordSource } from './Library.tsx';
import { Button, Icon, Empty } from './ui.tsx';
import './home-experiment.css';

const MeetingDialog = lazy(() => import('./creationDialogs.tsx').then(m => ({ default: m.MeetingDialog })));

const demoServiceNames: Partial<Record<string, string>> = {
  'vks.sever.example': 'VINTEO',
  'zoom.example': 'Zoom',
  'telemost.example': 'Яндекс Телемост',
};
type ScheduledMeeting = { time: string; title: string; url: string; preparationAreaId: string };
const demoSchedule: { dayOffset: number; meetings: ScheduledMeeting[] }[] = [
  { dayOffset: 0, meetings: [] },
  { dayOffset: 1, meetings: [
    { time: '10:00', title: 'Проектный комитет', url: 'https://vks.sever.example/project-committee', preparationAreaId: 'project' },
    { time: '15:00', title: 'Обсуждение итогов', url: 'https://telemost.example/project-review', preparationAreaId: 'project' },
  ] },
  { dayOffset: 2, meetings: [{ time: '14:30', title: 'Подготовка пилота', url: 'https://zoom.example/pilot-prep', preparationAreaId: 'pilot' }] },
  { dayOffset: 3, meetings: [{ time: '11:00', title: 'Синхронизация команды', url: 'https://telemost.example/team-sync', preparationAreaId: 'project' }] },
  { dayOffset: 4, meetings: [{ time: '15:00', title: 'Обсуждение интерфейса', url: 'https://zoom.example/interface-review', preparationAreaId: 'project' }] },
  { dayOffset: 5, meetings: [{ time: '12:00', title: 'Подготовка к релизу', url: 'https://vks.sever.example/release-prep', preparationAreaId: 'project' }] },
];
type MeetingSetup = { title: string; url?: string };
const schedulePageSize = 3;
const schedulePageCount = Math.ceil(demoSchedule.length / schedulePageSize);
const meetingInitialArea = 'personal';
const scheduleDateFormat = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'long', weekday: 'long', timeZone: 'UTC',
});

export default function MeetingHome(){
 const {state}=useStore();const {go,openRecord}=useNav();
 const [examples,setExamples]=useState(scheduleExamplesEnabled);const [meeting,setMeeting]=useState<MeetingSetup | null>(null);
 const [schedulePage, setSchedulePage] = useState(0);
 const meetingTrigger = useRef<HTMLElement | null>(null);
 const openMeeting = (details: MeetingSetup, trigger: HTMLElement) => {
  meetingTrigger.current = trigger;
  setMeeting(details);
 };
 const records=visibleRecords(state).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
 const drafts=state.drafts.filter(d=>d.server===state.server?.address);
 const attention=records.filter(r=>['processing-error','upload-error'].includes(r.status));
 const live=state.meetings.filter(m=>m.server===state.server?.address&&!['completed','cancelled'].includes(m.stage));
 const today = new Date();
 const nextMeeting = examples && demoSchedule.flatMap(({ dayOffset, meetings }) => meetings.map(meeting => {
   const [hours, minutes] = meeting.time.split(':').map(Number);
   const startsAt = new Date(today.getFullYear(), today.getMonth(), today.getDate() + dayOffset, hours, minutes);
   return { ...meeting, startsAt };
 })).find(meeting => meeting.startsAt > today);
 const preparation = nextMeeting && <MeetingPreparation meetingTitle={nextMeeting.title}
   startsAt={nextMeeting.startsAt.toISOString()} areaId={nextMeeting.preparationAreaId}/>;
 const scheduleDays = demoSchedule.slice(schedulePage * schedulePageSize, (schedulePage + 1) * schedulePageSize);
 const meetingAreaName = areaName(meetingInitialArea, state);
 const meetingAgentName = state.settings.agentName.trim();

 return <div className="page-scroll home-experiment"><div className="home-workspace"><h1 className="sr-only">Главная</h1>
 <PanelHeader><header className="heading-actions home-page-actions" aria-label="Действия на главной"><RecordingAction scope={{kind:'all'}}/><AddMenu/></header></PanelHeader>
 <section className="home-upcoming" aria-labelledby="upcoming-heading">
  <div className="home-section-heading">
   <div>
    <h2 id="upcoming-heading">Ближайшие совещания</h2>
    {examples && <p>Пример расписания. Календарь не подключён.</p>}
   </div>
   <div className="home-schedule-controls">
    <label className="home-demo-toggle"><Switch checked={examples} onCheckedChange={checked => { rememberScheduleExamples(checked); setExamples(checked); setSchedulePage(0); }} aria-label="Показать примеры совещаний"/>Демо</label>
    {examples && <ButtonGroup aria-label="Перелистывание расписания">
     <VButton size="400" variant="text" startIcon="chevron_left" aria-label="Предыдущие даты" aria-controls="home-schedule" disabled={schedulePage === 0} onClick={() => setSchedulePage(schedulePage - 1)}/>
     <VButton size="400" variant="text" startIcon="chevron_right" aria-label="Следующие даты" aria-controls="home-schedule" disabled={schedulePage === schedulePageCount - 1} onClick={() => setSchedulePage(schedulePage + 1)}/>
    </ButtonGroup>}
   </div>
  </div>
  <div className={examples ? 'home-schedule-surface' : 'home-schedule-surface home-schedule-off'}>
   {examples ? <>
    <span className="sr-only" role="status">Страница расписания {schedulePage + 1} из {schedulePageCount}</span>
    <div id="home-schedule" className="home-schedule-layout" role="list" aria-label="Демонстрационное расписание">
     {scheduleDays.map(({ dayOffset, meetings }) => {
      const date = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() + dayOffset));
      const dateTime = date.toISOString().slice(0, 10);
      const { day, month, weekday } = Object.fromEntries(scheduleDateFormat.formatToParts(date).map(part => [part.type, part.value]));

      return <div key={dayOffset} className="home-schedule-day" role="listitem">
        <time className="home-schedule-date" dateTime={dateTime} aria-current={dayOffset === 0 ? 'date' : undefined}>
         <span className="home-schedule-day-number vini-text-desktop-headline-medium-1200">{day}</span>{' '}
         <span className="home-schedule-date-copy vini-text-desktop-body-medium-500">
          <span>{month}</span>{' '}
          <span className="home-schedule-weekday vini-text-desktop-caption-regular-400">{weekday}</span>
         </span>
         {dayOffset === 0 && <Badge variant="secondary" color="accent">Сегодня</Badge>}
        </time>
        <div className="home-schedule-events">
         {meetings.length ? meetings.map((event, eventIndex) => {
          const details = [demoServiceNames[new URL(event.url).hostname], meetingAgentName, meetingAreaName].filter(Boolean).join('\u00a0· ');
          return <Fragment key={event.url}>
           {eventIndex > 0 && <ItemSeparator aria-hidden="true"/>}
           <Item size="xs" className="home-event-row">
            <ItemHeader>
             <ItemTitle>{event.title}</ItemTitle>
             <ItemActions>
              <Button small aria-label={`Настроить встречу «${event.title}»`} aria-haspopup="dialog" onClick={click => openMeeting(event, click.currentTarget)}>Настроить</Button>
             </ItemActions>
            </ItemHeader>
            <ItemContent>
             <ItemDescription className="home-event-details">
              <time dateTime={`${dateTime}T${event.time}`}>{event.time}</time>&nbsp;· {details}
             </ItemDescription>
            </ItemContent>
           </Item>
          </Fragment>;
         }) : <div className="home-schedule-empty-content vini-text-desktop-body-regular-500"><Icon name="clock" size={24}/>Встреч нет</div>}
        </div>
       </div>;
     })}
    </div>
   </> : <VEmpty><EmptyHeader><EmptyTitle><h3 className="home-empty-heading">Календарь не подключён</h3></EmptyTitle><EmptyDescription>Примеры совещаний скрыты. Можно добавить встречу по ссылке.</EmptyDescription></EmptyHeader><EmptyContent><VButton size="400" variant="outline" aria-haspopup="dialog" onClick={click => openMeeting({ title: '' }, click.currentTarget)}>Добавить по ссылке</VButton></EmptyContent></VEmpty>}
  </div>
 </section>
 {(preparation || drafts.length+attention.length+live.length>0)&&<section aria-labelledby="continue-heading"><div className="home-section-heading"><h2 id="continue-heading">Продолжить работу</h2></div><div className="home-attention">
 {preparation}
 {drafts.map(d=><Item key={d.id} render={<button type="button"/>} variant="outline" className="home-task" onClick={()=>go({page:'recorder',id:d.id})}><span className="row-source"><Icon name="waveform" size={19}/></span><ItemContent><ItemTitle><span className="sr-only">Продолжить запись: </span>{d.title}</ItemTitle><ItemDescription>Незавершённая запись · {areaName(d.areaId,state)}</ItemDescription></ItemContent><span className="home-task-facts"><span>{formatDuration(d.seconds)}</span><small className="vini-text-desktop-caption-regular-400">{dateLabel(d.createdAt,false)}</small></span></Item>)}
 {live.map(m=><Item key={m.id} render={<button type="button"/>} variant="outline" className={`home-task${m.stage==='error'?' home-task-error':''}`} onClick={()=>go({page:'meeting',id:m.id,section:'summary'})}><span className={`row-source row-source--${m.stage==='error'?'danger':'accent'}`}><Icon name="conference" size={19}/></span><ItemContent><ItemTitle>{m.title}</ItemTitle><ItemDescription>{meetingLabel(m)}</ItemDescription></ItemContent><span className="home-task-facts">{areaName(m.areaId,state)}<small className="vini-text-desktop-caption-regular-400">{dateLabel(new Date(m.startedAt).toISOString(),false)}</small></span></Item>)}
 {attention.map(r=><Item key={r.id} render={<button type="button"/>} variant="outline" className="home-task home-task-error" onClick={()=>openRecord(r.id,{kind:'all'},false,{title:'Продолжить работу',recordIds:attention.map(record=>record.id)})}><RecordSource record={r}/><ItemContent><ItemTitle><span className="sr-only">Открыть запись: </span>{r.title}</ItemTitle><ItemDescription><span className="home-task-status">{statusPresentation(r,state.settings).label}</span> · {areaName(r.areaId,state)}</ItemDescription></ItemContent><span className="home-task-facts"><span>{formatDuration(r.duration)}</span><small className="vini-text-desktop-caption-regular-400">{dateLabel(r.createdAt,false)}</small></span></Item>)}
 </div></section>}
 <section aria-labelledby="recent-heading"><div className="home-section-heading"><div><h2 id="recent-heading">Недавно созданные</h2></div><Button small variant="ghost" onClick={()=>go({page:'library',scope:{kind:'all'}})}>Все записи</Button></div><div className="home-recent-list">{records.slice(0,6).map(r=>{const status=statusPresentation(r,state.settings);const showStatus=r.status!=='ready'||Boolean(r.operation)||Boolean(r.noSpeech);const statusText=`${status.label}${status.percent!==undefined?` · ${status.percent}%`:''}`;return <Item key={r.id} render={<button type="button"/>} className="home-recent" data-testid={`meeting-card-${r.id}`} onClick={()=>openRecord(r.id,{kind:'all'},false,{title:'Недавно созданные',recordIds:records.slice(0,6).map(record=>record.id)})}><RecordSource record={r} size={24}/><ItemContent><ItemTitle>{r.title}</ItemTitle>{showStatus&&<ItemDescription className="home-recent-preview">{statusText}</ItemDescription>}{r.transcript[0]?.text?<ItemDescription className="home-recent-preview">{`Из транскрипции: «${r.transcript[0].text.split(/(?<=[.!?])\s/)[0]}»`}</ItemDescription>:!showStatus&&<ItemDescription className="home-recent-preview">{statusText}</ItemDescription>}<ItemDescription><small className="vini-text-desktop-caption-regular-400">{dateLabel(r.createdAt,false)} · {areaName(r.areaId,state)} · {SOURCE_NAMES[r.source]} · {formatDuration(r.duration)}</small></ItemDescription></ItemContent><Icon name="right"/></Item>;})}</div>{!records.length&&<Empty icon="file" title="Пока нет записей" description="Запишите разговор или добавьте файл. Здесь появятся его материалы."/>}</section>

 {meeting && <Suspense fallback={null}><MeetingDialog open onClose={()=>setMeeting(null)} initialArea={meetingInitialArea} initialTitle={meeting?.title} initialUrl={meeting?.url} finalFocus={meetingTrigger}/></Suspense>}
 </div></div>;
}
