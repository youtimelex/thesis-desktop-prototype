import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canRequestDemoBrief, demoMeetingSources, rememberScheduleExamples, sampleMeetingBrief, scheduleExamplesEnabled,
} from '../src/demoPreparation.ts';
import { initialState } from '../src/fixtures.ts';
import { reducer } from '../src/model.ts';
import type { AppState } from '../src/types.ts';

const now = Date.parse('2026-12-10T12:00:00Z');
const next = '2026-12-11T12:00:00Z';
const sources = (state: AppState) => demoMeetingSources(state, 'project', 'Проектный комитет', next, now);

test('only the designated local preview may request an automatic demo brief', () => {
  assert.ok(canRequestDemoBrief(new URL('http://127.0.0.1:4192/?preview=1#/home')));
  for (const address of [
    'http://127.0.0.1:4192/#/home',
    'http://127.0.0.1:4192/?preview=0#/home',
    'https://thesis-desktop-demo.layero.app/?preview=1#/home',
    'https://thesis-desktop-demo.layero.app/#/home',
    'https://other.example/?preview=1#/home',
  ]) assert.equal(canRequestDemoBrief(new URL(address)), false);
});

test('same area and title cannot include an import, dictation or meeting in the demo brief', () => {
  const state = initialState();
  const project = state.records[0];
  const imported = { ...project, id: 'my-import', summary: 'Приватная запись' };
  const captured = { ...imported, id: 'my-audio', audioId: 'audio' };
  const meeting = { ...imported, id: 'my-call', bridgeId: 'call' };
  const list = sources({ ...state, records: [imported, captured, meeting, ...state.records] });
  assert.deepEqual(list.map(s => s.recordId), ['project-committee', 'team-sync']);
  assert.doesNotMatch(JSON.stringify(list), /Приватная запись/);
  for (const item of [captured, meeting]) {
    const unexpected = { ...item, id: project.id };
    assert.deepEqual(sources({ ...state, records: [unexpected] }), []);
    assert.deepEqual(sources({ ...state, records: [unexpected, project] }), []);
  }
});

test('only accessible, current, previous example material is eligible', () => {
  const state = initialState();
  const project = state.records[0];
  assert.deepEqual(sources({ ...state, authenticated: false }), []);
  assert.deepEqual(sources({ ...state, server: { address: 'other.example', organization: 'Другая' } }), []);
  assert.deepEqual(sources({ ...state, records: [] }), []);
  for (const patch of [
    { areaId: 'personal' }, { server: 'other.example' }, { createdAt: next },
    { materials: { summary: false, transcript: false } },
  ]) assert.deepEqual(sources({ ...state, records: [{ ...project, ...patch }] }), []);
  assert.deepEqual(demoMeetingSources(state, 'personal', project.title, next, now), []);
  assert.deepEqual(demoMeetingSources(state, 'project', project.title, '2026-07-01', now), []);
});

test('offline sample preparation cites current decisions and supported follow-ups only', () => {
  const state = initialState();
  const list = sources({ ...state, settings: { ...state.settings, network: 'offline' } });
  const result = sampleMeetingBrief(list);
  assert.equal(result.decisions.length, 3);
  assert.equal(result.questions.length, 3);
  for (const decision of result.decisions) {
    const source = list.find(s => s.recordId === decision.recordId)!;
    assert.ok(source.text.replaceAll('**', '').includes(decision.text));
  }
  assert.deepEqual(result.questions.map(q => q.recordId), ['project-committee', 'project-committee', 'team-sync']);
  const withoutTeam = sampleMeetingBrief(list.slice(0, 1));
  assert.equal(withoutTeam.questions.length, 2);
  assert.deepEqual(sampleMeetingBrief([]), { decisions: [], questions: [] });
});

test('a transcript edit replaces an obsolete summary in API input and offline citations', () => {
  const state = initialState();
  const project = state.records[0];
  const text = 'Решили выпускать мобильный клиент в пятницу.';
  const changed = reducer(state, { type: 'edit-transcript', id: project.id, segmentId: project.transcript[0].id, text, now });
  const list = sources(changed);
  assert.equal(list[0].material, 'transcript');
  assert.ok(list[0].text.includes(text));
  assert.ok(!list[0].text.includes('## Что решили'));
  const result = sampleMeetingBrief(list);
  assert.deepEqual(result.decisions, [{ text, recordId: project.id }]);
  assert.deepEqual(result.questions.map(q => q.recordId), ['team-sync']);
});

test('demo visibility follows the tab session and tolerates a blocked store', () => {
  const session = () => {
    const data = new Map<string, string>();
    return () => ({ getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) } as Storage);
  };
  const tab = session();
  assert.ok(scheduleExamplesEnabled(tab));
  rememberScheduleExamples(false, tab);
  assert.equal(scheduleExamplesEnabled(tab), false);
  assert.ok(scheduleExamplesEnabled(session()));
  rememberScheduleExamples(true, tab);
  assert.ok(scheduleExamplesEnabled(tab));
  const blocked = () => { throw new Error('Storage disabled'); };
  assert.ok(scheduleExamplesEnabled(blocked));
  assert.doesNotThrow(() => rememberScheduleExamples(false, blocked));
});
