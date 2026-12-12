export const initialDate = '2026-12-11';
export const workstreams = [
  'Partnerships', 'Digital inclusion', 'Digital skills', 'Financial inclusion',
  'Energy', 'Entrepreneurship', 'Service mapping',
];
export const statuses = ['Not started', 'In progress', 'Waiting on partner', 'Blocked', 'Complete', 'Cancelled'];

const dayMs = 86_400_000;

export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    && value >= '2000-01-01' && value <= '2099-12-31';
}

export function addDays(date, days) {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * dayMs).toISOString().slice(0, 10);
}

export function weekStarts(date) {
  const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

export function checkAction(row) {
  if (!workstreams.includes(row.workstream) || !row.partner || !row.action || !row.owner) return 'Fill in the workstream, partner, action and owner role.';
  if (!statuses.includes(row.status)) return 'Select a valid status.';
  if (!isDate(row.logged) || !isDate(row.due) || row.due < row.logged) return 'Choose a due date on or after the logged date.';
  if (row.status === 'Complete' && (!isDate(row.completed) || row.completed < row.logged)) return 'Enter a completion date on or after the logged date.';
  if (row.status !== 'Complete' && row.completed) return 'Clear the completion date or mark the action complete.';
  if (row.status === 'Blocked' && !row.update) return 'Describe the blocker so the reviewer knows what to follow up on.';
  return '';
}

export function classify(row, reviewDate, monday = weekStarts(reviewDate), horizon = addDays(reviewDate, 7)) {
  if (checkAction(row) || row.status === 'Cancelled' || row.logged > reviewDate) return 'excluded';
  if (row.status === 'Complete' && row.completed <= reviewDate) {
    return row.completed >= monday ? 'completed' : 'completedEarlier';
  }
  if (row.due < reviewDate) return 'overdue';
  if (row.due === reviewDate) return 'due';
  return row.due <= horizon ? 'upcoming' : 'openLater';
}

export function summarize(actions, reviewDate) {
  const monday = weekStarts(reviewDate);
  const horizon = addDays(reviewDate, 7);
  const rows = actions.map(action => ({ action, timing: classify(action, reviewDate, monday, horizon), issue: checkAction(action) }));
  const blocked = rows.filter(row => row.timing !== 'excluded' && row.action.status === 'Blocked');
  const overdue = rows.filter(row => row.timing === 'overdue');
  const completed = rows.filter(row => row.timing === 'completed');
  const due = rows.filter(row => row.timing === 'due');
  const upcoming = rows.filter(row => row.timing === 'upcoming');
  return {
    monday, horizon, rows, blocked, overdue, completed, due, upcoming,
    issues: rows.filter(row => row.issue),
    attention: rows.filter(row => row.timing === 'overdue' || (row.timing !== 'excluded' && row.action.status === 'Blocked')),
  };
}

export function nextActionId(actions) {
  const latest = actions.reduce((highest, row) => {
    const sequence = /^ACT-(\d+)$/.exec(row.id);
    return sequence ? Math.max(highest, Number(sequence[1])) : highest;
  }, 0);
  return 'ACT-' + String(latest + 1).padStart(3, '0');
}

const sample = [
  ['Digital skills','Acacia Training Collective','Confirm the room for the workshop','Field coordination','12-07','12-10','Waiting on partner','','The partner has yet to confirm the room.'],
  ['Digital inclusion','Blue Ridge Learning Hub','Test the laptop setup','Programme support','12-08','12-11','Complete','12-10','The test setup worked.'],
  ['Energy','Cedar Valley Energy Co-op','Confirm equipment availability','Field coordination','12-07','12-10','Blocked','','The supplier needs to revise the delivery date.'],
  ['Financial inclusion','Horizon Skills Network','Review the workshop outline','Partnerships team','12-09','12-15','In progress','','A draft is ready for internal review.'],
  ['Entrepreneurship','Meadow Enterprise Hub','Share the draft agenda','Partnerships team','12-09','12-16','Not started','',''],
  ['Digital skills','Acacia Training Collective','Confirm accessible classroom access','Field coordination','12-09','12-11','Blocked','','The venue needs to confirm step-free access.'],
  ['Digital inclusion','Blue Ridge Learning Hub','Confirm equipment handover time','Programme support','12-08','12-11','In progress','','The proposed time is under review.'],
  ['Service mapping','Northbank Services Forum','Compile the public provider list','Research support','12-03','12-07','Complete','12-07','The team reviewed the draft list.'],
  ['Energy','Cedar Valley Energy Co-op','Agree the maintenance check date','Field coordination','12-10','12-22','In progress','',''],
  ['Partnerships','Meadow Enterprise Hub','Send the earlier meeting invitation','Partnerships team','12-08','12-10','Cancelled','','The team agreed on a different meeting.'],
  ['Partnerships','Northbank Services Forum','Share the meeting action notes','Partnerships team','12-01','12-04','Complete','12-04','The team reviewed the action notes.'],
];

export function sampleActions() {
  return sample.map(([workstream, partner, action, owner, logged, due, status, completed, update], index) => ({
    id: 'ACT-' + String(index + 1).padStart(3, '0'), workstream, partner, action, owner,
    logged: '2026-' + logged, due: '2026-' + due, status,
    completed: completed ? '2026-' + completed : '', update,
  }));
}
