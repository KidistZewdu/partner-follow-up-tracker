import assert from 'node:assert/strict';
import test from 'node:test';
import { checkAction, classify, initialDate, isDate, nextActionId, sampleActions, summarize, weekStarts } from '../docs/logic.mjs';

test('the initial weekly brief reconciles with the fictional workbook example', () => {
  const report = summarize(sampleActions(),initialDate);
  assert.equal(report.monday,'2026-12-07');
  assert.deepEqual([report.completed.length,report.overdue.length,report.blocked.length,report.due.length,report.upcoming.length],[2,2,2,2,2]);
  assert.deepEqual(report.attention.map(row=>row.action.id),['ACT-001','ACT-003','ACT-006']);
  assert.equal(report.issues.length,0);
});

test('a completion moves an overdue record out of the review list at the correct date', () => {
  const rows = sampleActions();
  rows[0] = {...rows[0],status:'Complete',completed:'2026-12-11'};
  assert.equal(classify(rows[0],'2026-12-10'),'due');
  assert.equal(classify(rows[0],'2026-12-11'),'completed');
  const report = summarize(rows,initialDate);
  assert.equal(report.completed.length,3);
  assert.equal(report.overdue.length,1);
});

test('date boundaries, cancellations and missing blockers are checked', () => {
  const [first] = sampleActions();
  assert.equal(isDate('2026-02-30'),false);
  assert.equal(weekStarts('2026-12-13'),'2026-12-07');
  assert.equal(classify({...first,due:'2026-12-18'},initialDate),'upcoming');
  assert.equal(classify({...first,due:'2026-12-19'},initialDate),'openLater');
  assert.equal(classify({...first,status:'Cancelled'},initialDate),'excluded');
  assert.match(checkAction({...first,status:'Blocked',update:''}),/blocker/);
  assert.match(checkAction({...first,due:'2026-12-06'}),/due date/);
  assert.equal(nextActionId(sampleActions()),'ACT-012');
});
