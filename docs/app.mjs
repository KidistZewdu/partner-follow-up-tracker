import { checkAction, initialDate, isDate, nextActionId, sampleActions, statuses, summarize, workstreams } from './logic.mjs';

const key = 'partner-follow-up-tracker.v1';
const notes = document.querySelector('#storage-note');
let storageState = 'available';
let savedValue;

function readWorkspace() {
  const example = { actions:sampleActions(), reviewDate:initialDate };
  try {
    savedValue = localStorage.getItem(key);
  } catch {
    storageState = 'unavailable';
    return example;
  }
  if (savedValue === null) return example;

  try {
    const saved = JSON.parse(savedValue);
    const fields = ['id','workstream','partner','action','owner','status','logged','due'];
    if (Array.isArray(saved?.actions) && isDate(saved.reviewDate) && saved.actions.every(row =>
      row && fields.every(name => typeof row[name] === 'string') &&
      ['completed','update'].every(name => row[name] == null || typeof row[name] === 'string')
    )) return saved;
  } catch {
    // Keep the original browser data if it cannot be decoded.
  }
  storageState = 'unreadable';
  return example;
}

let workspace = readWorkspace();

function commitWorkspace(next) {
  if (storageState !== 'unreadable') {
    try {
      if (localStorage.getItem(key) !== (savedValue ?? null)) return 'conflict';
      const serialized = JSON.stringify(next);
      localStorage.setItem(key, serialized);
      savedValue = serialized;
      storageState = 'available';
    } catch {
      storageState = 'unavailable';
    }
  }
  workspace = next;
  showStorage();
  return storageState === 'available' ? 'saved' : 'temporary';
}

function showStorage() {
  const messages = {
    available:'Practice changes stay in this browser.',
    unreadable:'Saved data could not be read. Practice changes last until you reload.',
    unavailable:'Browser storage is unavailable. Practice changes last until you reload.',
  };
  notes.textContent = messages[storageState];
}

const conflictMessage = 'This workspace changed in another tab. Keep a copy of your edits, then reload this tab.';
const main = document.querySelector('#main-content');
const dialog = document.querySelector('#editor');
const form = document.querySelector('#action-form');
const formError = document.querySelector('#form-error');
const field = name => form.elements.namedItem(name);
const areas = ['weekly-brief','follow-ups','requirements'];
let reportView = 'attention';
let search = '';
let statusFilter = 'all';
let selectedAction = null;
let toastTimer;

const views = [
  ['attention','Needs attention'], ['completed','Completed this week'], ['due','Due on review date'],
  ['upcoming','Due next 7 days'], ['overdue','Overdue'], ['blocked','Blocked'],
];
const tags = {
  'Not started':'neutral','In progress':'blue','Waiting on partner':'amber',
  Blocked:'red',Complete:'green',Cancelled:'neutral',
};
const dates = new Intl.DateTimeFormat('en-GB', {day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const fullDates = new Intl.DateTimeFormat('en-GB', {weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
const asDate = value => new Date(value + 'T12:00:00Z');
const formatDate = value => isDate(value) ? dates.format(asDate(value)) : '—';
const formatDay = value => fullDates.format(asDate(value));
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;',
})[character]);
const options = (list, selected = '') => list.map(value =>
  '<option' + (value === selected ? ' selected' : '') + '>' + escape(value) + '</option>').join('');

function viewName() {
  const route = window.location.hash.slice(1);
  return areas.includes(route) ? route : 'weekly-brief';
}
function render() {
  const view = viewName();
  document.body.classList.toggle('brief-page', view === 'weekly-brief');
  document.querySelectorAll('.rail nav a').forEach(link => {
    if (link.getAttribute('href') === '#' + view) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  });
  main.innerHTML = view === 'follow-ups' ? renderLog() : view === 'requirements' ? renderRequirements() : renderBrief();
}

function rowList(rows, empty = '<p class="empty">No actions to show for this review date.</p>') {
  if (!rows.length) return empty;
  return `<div class="action-rows">
    <div class="row-head" aria-hidden="true"><span>Partner and action</span><span>Owner and due date</span><span>Status</span><span></span></div>
    <ul class="action-list">${rows.map(({ action,rowIssue = '',timing }) => `<li class="action-row">
      <div class="action-description"><span class="record-meta">${escape(action.id)} · ${escape(action.partner)}</span>
        <strong>${escape(action.action)}</strong>
        ${action.update ? `<p class="row-update">${escape(action.update)}</p>` : ''}
        ${rowIssue ? `<p class="row-update issue">${escape(rowIssue)}</p>` : ''}
      </div>
      <div class="row-owner">
        <span>${escape(action.owner)}</span>
        <span class="row-deadline${timing === 'overdue' ? ' overdue' : ''}">
          <time datetime="${escape(action.due)}">${formatDate(action.due)}</time>
          ${timing === 'overdue' ? '<span class="deadline-label">Overdue</span>' : ''}
        </span>
      </div>
      <div class="row-status"><span class="status ${tags[action.status] ?? 'neutral'}">${escape(action.status)}</span></div>
      <button class="button small" type="button" data-edit="${escape(action.id)}" aria-label="Edit ${escape(action.id)}">Edit</button>
    </li>`).join('')}</ul>
  </div>`;
}

function renderBrief() {
  const brief = summarize(workspace.actions, workspace.reviewDate);
  const metrics = [
    ['completed','Completed this week','Finished since Monday','green'],
    ['overdue','Overdue','Past the review date','red'],
    ['blocked','Blocked','Waiting for a decision or input','amber'],
    ['upcoming','Due next 7 days','After the review date','blue'],
  ];
  const articleLabel = views.find(([id]) => id === reportView)[1];
  const ready = brief.rows.length - brief.issues.length;
  const rows = brief[reportView];
  const cutOff = escape(workspace.reviewDate);
  return `<div class="page-heading brief-heading">
    <div><h1>Weekly brief</h1><p>Partner actions for ${formatDay(brief.monday)} to ${formatDay(workspace.reviewDate)}</p>
      <p class="print-context">Fictional demo data · Review date ${formatDate(workspace.reviewDate)}</p>
    </div>
    <div class="brief-controls">
      <label class="date-control">Review date<input id="review-date" type="date" value="${cutOff}" min="2000-01-01" max="2099-12-31" required></label>
      <button type="button" class="button secondary" data-print>Print this view</button>
    </div>
  </div>
  <div class="metric-grid" aria-label="Weekly totals">${metrics.map(([id,label,detail,tone]) => `<button type="button" class="metric ${tone}" data-view="${id}" aria-pressed="${reportView === id}">
    <span>${label}</span><strong>${brief[id].length}</strong><small>${detail}</small></button>`).join('')}</div>
  <div class="brief-layout">
    <section class="panel" aria-labelledby="report-title">
      <div class="panel-heading"><div><h2 id="report-title" tabindex="-1">${articleLabel}</h2><p>${rows.length} ${rows.length === 1 ? 'action' : 'actions'} in this view</p></div>
        <label class="view-control">Show<select id="report-view">${views.map(([id,label]) => `<option value="${id}"${id === reportView ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
      </div>
      <div aria-label="${articleLabel}">${rowList(rows)}</div>
    </section>
    <aside class="brief-aside">
      <section class="panel info-panel" aria-labelledby="check-title">
        <h2 id="check-title">Data quality</h2>
        <dl class="quality"><div><dt>Actions ready</dt><dd>${ready}</dd></div><div><dt>Needs correction</dt><dd>${brief.issues.length}</dd></div></dl>
        ${brief.issues.length ? '<a class="text-link" href="#follow-ups">Review the action log</a>' : '<p>All action records pass the required checks.</p>'}
      </section>
      <section class="panel info-panel">
        <h2>Reporting rules</h2>
        <p>An action is overdue once its deadline has passed. A blocked action can also be overdue, and it appears once in the review list.</p>
        <p>The brief uses current statuses. Use a dated copy when you need a historical record.</p>
      </section>
    </aside>
  </div>`;
}

function filteredActions() {
  const query = search.trim().toLowerCase();
  return workspace.actions.filter(action => (statusFilter === 'all' || action.status === statusFilter)
    && (!query || [action.id,action.action,action.partner,action.workstream,action.owner].some(text => text.toLowerCase().includes(query))));
}
function renderLog() {
  return `<div class="page-heading"><div><h1>Follow-ups</h1><p>Record who owns the next step and when it’s due.</p></div></div>
    <section class="panel" aria-labelledby="log-title">
      <div class="panel-heading log-heading"><div><h2 id="log-title" tabindex="-1">Partner actions</h2><p id="log-count" role="status"></p></div>
        <div class="log-filters">
          <label>Search actions<input id="search" type="search" placeholder="Action, partner, or ID" value="${escape(search)}"></label>
          <label>Status<select id="status-filter"><option value="all">All statuses</option>${options(statuses,statusFilter)}</select></label>
        </div>
      </div>
      <div id="log-rows">${renderLogRows()}</div>
    </section>`;
}
function renderLogRows() {
  const rows = summarize(filteredActions(),workspace.reviewDate).rows.map(row => ({ ...row, rowIssue:row.issue }));
  const empty = search.trim() || statusFilter !== 'all'
    ? '<div class="empty"><p>No actions match your search and filters.</p><button class="button secondary" data-clear-filters type="button">Clear filters</button></div>'
    : '<div class="empty"><p>Your action log is empty.</p><button class="button primary" data-add type="button">Add action</button></div>';
  return rowList(rows, empty);
}
function updateLogCount() {
  const label = document.querySelector('#log-count');
  if (label) label.textContent = filteredActions().length + ' of ' + workspace.actions.length + ' actions';
}
function refreshLogRows() {
  updateLogCount();
  document.querySelector('#log-rows').innerHTML = renderLogRows();
}

function renderRequirements() {
  return `<div class="page-heading"><div><h1>Requirements</h1><p>What the demo supports and what a team should agree before a shared pilot.</p></div></div>
    <div class="requirements">
      <section class="panel info-panel">
        <h2>What the workflow supports</h2>
        <ul class="requirements-list">
          <li><strong>Partner coordination</strong><p>Track the organization, next step, owner role, deadline and status.</p></li>
          <li><strong>Implementation and field follow-up</strong><p>Group actions by workstream. Keep a short update and record what is blocking progress.</p></li>
          <li><strong>Weekly reporting</strong><p>Summarize completed work, overdue actions and upcoming deadlines for a chosen review date.</p></li>
          <li><strong>Service mapping and data quality</strong><p>Log actions for public provider research and check dates, statuses and missing details.</p></li>
          <li><strong>Privacy</strong><p>Keep practice records fictional and at the organization or activity level.</p></li>
        </ul>
      </section>
      <section class="panel info-panel">
        <h2>Confirm before a pilot</h2>
        <ul class="requirements-list">
          <li><strong>Existing workflow</strong><p>Which tracker and weekly report does the team already use?</p></li>
          <li><strong>Ownership</strong><p>Who enters updates, resolves blockers and reviews the brief?</p></li>
          <li><strong>Reporting rules</strong><p>What is the cutoff, who receives the brief and when should delays be escalated?</p></li>
          <li><strong>Data and access</strong><p>Which fields and storage location are approved, and who can see or edit the records?</p></li>
          <li><strong>Pilot acceptance</strong><p>Can the team reconcile a weekly brief with the action log and find follow-ups more quickly?</p></li>
        </ul>
      </section>
    </div>`;
}

function syncEditorFields() {
  const complete = field('status').value === 'Complete';
  const blocked = field('status').value === 'Blocked';
  document.querySelector('#completed-field').hidden = !complete;
  field('completed').required = complete;
  field('update').required = blocked;
  document.querySelector('#update-label').textContent = blocked ? 'Describe the blocker (required)' : 'Latest update (optional)';
}
function openEditor(action) {
  selectedAction = action;
  form.reset();
  formError.hidden = true;
  document.querySelector('#editor-description').textContent = action
    ? 'Update the action details or its status.' : 'Use fictional, organization-level details.';
  document.querySelector('#editor-title').textContent = action ? 'Edit ' + action.id : 'Add action';
  const start = action ?? {logged:workspace.reviewDate,due:workspace.reviewDate,status:'Not started',workstream:workstreams[0]};
  for (const name of ['workstream','partner','action','owner','logged','due','status','completed','update']) field(name).value = start[name] ?? '';
  syncEditorFields();
  dialog.showModal();
  field(action ? 'status' : 'action').focus();
}
function toast(message) {
  const element = document.querySelector('#toast');
  element.textContent = message;
  element.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { element.hidden = true; }, 4000);
}

field('status').innerHTML = options(statuses);
field('workstream').innerHTML = options(workstreams);
for (const name of ['logged','due','completed']) {
  field(name).min = '2000-01-01';
  field(name).max = '2099-12-31';
}
field('status').addEventListener('change',syncEditorFields);
form.addEventListener('submit',event => {
  event.preventDefault();
  const action = Object.fromEntries([...new FormData(form)].map(([name,value]) => [name,value.trim()]));
  if (action.status !== 'Complete') action.completed = '';
  const problem = checkAction(action);
  if (problem) {
    formError.textContent = problem;
    formError.hidden = false;
    return;
  }
  action.id = selectedAction?.id ?? nextActionId(workspace.actions);
  const existing = workspace.actions.findIndex(row => row.id === action.id);
  const actions = [...workspace.actions];
  if (existing >= 0) actions[existing] = action;
  else actions.unshift(action);
  const result = commitWorkspace({ ...workspace, actions });
  if (result === 'conflict') {
    formError.textContent = conflictMessage;
    formError.hidden = false;
    return;
  }
  dialog.close();
  if (existing < 0) {
    search = '';
    statusFilter = 'all';
    window.location.hash = 'follow-ups';
  }
  refresh();
  const editButton = [...main.querySelectorAll('[data-edit]')].find(button => button.dataset.edit === action.id);
  (editButton ?? main.querySelector('#report-title, #log-title'))?.focus({preventScroll:true});
  const message = existing < 0 ? ' added' : ' updated';
  toast(action.id + message + (result === 'temporary' ? ' for this visit only.' : '.'));
});

function refresh() {
  render();
  updateLogCount();
}
document.addEventListener('click',event => {
  const target = event.target.closest('button');
  if (!target) return;
  if (target.hasAttribute('data-add')) openEditor(null);
  if (target.hasAttribute('data-close')) dialog.close();
  if (target.hasAttribute('data-print')) window.print();
  if (target.hasAttribute('data-clear-filters')) {
    search = '';
    statusFilter = 'all';
    document.querySelector('#search').value = '';
    document.querySelector('#status-filter').value = 'all';
    refreshLogRows();
    document.querySelector('#search').focus();
  }
  if (target.dataset.edit) {
    const row = workspace.actions.find(action => action.id === target.dataset.edit);
    if (row) openEditor(row);
  }
  if (target.dataset.view) {
    reportView = target.dataset.view;
    refresh();
    document.querySelector('[data-view="' + reportView + '"]')?.focus();
  }
});
document.addEventListener('change',event => {
  if (event.target.id === 'review-date') {
    const value = event.target.value;
    if (!isDate(value)) {
      event.target.value = workspace.reviewDate;
      toast('Choose a valid review date.');
      return;
    }
    const result = commitWorkspace({ ...workspace, reviewDate:value });
    if (result === 'conflict') {
      event.target.value = workspace.reviewDate;
      toast(conflictMessage);
      return;
    }
    refresh();
    document.querySelector('#review-date')?.focus();
  } else if (event.target.id === 'report-view') {
    reportView = event.target.value;
    refresh();
    document.querySelector('#report-view')?.focus();
  } else if (event.target.id === 'status-filter') {
    statusFilter = event.target.value;
    refreshLogRows();
  }
});
document.addEventListener('input',event => {
  if (event.target.id === 'search') {
    search = event.target.value;
    refreshLogRows();
  }
});
window.addEventListener('hashchange',() => {
  if (window.location.hash === '#main-content') return;
  refresh();
  window.scrollTo(0,0);
});

showStorage();
refresh();
