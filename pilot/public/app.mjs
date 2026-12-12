import { checkAction, initialDate, isDate, nextActionId, sampleActions, statuses, summarize, workstreams } from './logic.mjs';

const entry = document.querySelector('#pilot-entry');
const skipLink = document.querySelector('.skip');
const shell = document.querySelector('#pilot-workspace');
const identityLabel = document.querySelector('#pilot-user');
const signIn = document.querySelector('#pilot-sign-in');
const signInError = document.querySelector('#pilot-error');
let workspace = { actions:[], reviewDate:initialDate };
let history = [];
let identity = null;
let saving = false;
let refreshing = false;
let requestId;

async function api(path, method = 'GET', data) {
  const response = await fetch('/api/' + path,{
    method,
    headers:data ? {'Content-Type':'application/json'} : undefined,
    body:data ? JSON.stringify(data) : undefined,
  });
  if (response.status === 204) return;
  const result = await response.json();
  if (response.ok) return result;
  const error = new Error(result.error ?? 'The tracker could not complete the request.');
  error.status = response.status;
  throw error;
}

function showSignIn(message) {
  identity = null;
  workspace = { actions:[], reviewDate:initialDate };
  history = [];
  main.replaceChildren();
  shell.hidden = true;
  skipLink.hidden = true;
  entry.hidden = false;
  identityLabel.hidden = true;
  document.querySelector('[data-sign-out]').hidden = true;
  document.querySelector('.header-actions [data-add]').hidden = true;
  signInError.textContent = message ?? '';
  signInError.hidden = !message;
}

function showWorkspace(result) {
  identity = result.user;
  workspace.actions = result.actions;
  history = result.history;
  entry.hidden = true;
  shell.hidden = false;
  skipLink.hidden = false;
  identityLabel.hidden = false;
  identityLabel.textContent = identity.name;
  document.querySelector('[data-sign-out]').hidden = false;
  document.querySelector('.header-actions [data-add]').hidden = identity.role !== 'editor';
  refresh();
}

async function loadShared() {
  if (refreshing || saving) return;
  refreshing = true;
  try { showWorkspace(await api('workspace')); }
  catch (error) {
    if (error.status === 401) showSignIn(identity ? 'Your session ended. Sign in again.' : undefined);
    else if (identity) toast(error.message);
    else showSignIn('The shared workspace is unavailable. Try again shortly.');
  } finally { refreshing = false; }
}
const main = document.querySelector('#main-content');
const dialog = document.querySelector('#editor');
const form = document.querySelector('#action-form');
const formError = document.querySelector('#form-error');
const field = name => form.elements.namedItem(name);
const areas = ['weekly-brief','follow-ups','history'];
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
  document.body.classList.toggle('read-only', identity.role !== 'editor');
  document.querySelectorAll('.rail nav a').forEach(link => {
    if (link.getAttribute('href') === '#' + view) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  });
  main.innerHTML = view === 'follow-ups' ? renderLog() : view === 'history' ? renderHistory() : renderBrief();
}

function rowList(rows, empty = '<p class="empty">No actions to show for this review date.</p>') {
  if (!rows.length) return empty;
  return `<div class="action-rows">
    <div class="row-head" aria-hidden="true"><span>Partner and action</span><span>Owner and due date</span><span>Status</span>${identity.role === 'editor' ? '<span></span>' : ''}</div>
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
      ${identity.role === 'editor' ? `<button class="button small" type="button" data-edit="${escape(action.id)}" aria-label="Edit ${escape(action.id)}">Edit</button>` : ''}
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
    : '<p class="empty">The action log is empty.</p>';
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

const auditTime = new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short'});

function renderHistory() {
  return `<div class="page-heading"><div><h1>Change history</h1><p>Recent edits to the shared action log.</p></div></div>
    <section class="panel history-panel" aria-label="Recent staff changes">
      ${history.length ? `<ul class="action-list">${history.map(event => {
        const {before,after} = event;
        const labels = {workstream:'workstream',partner:'partner',action:'action title',owner:'owner',logged:'logged date',due:'due date',status:'status',completed:'completion date',update:'latest update'};
        const changed = before ? Object.keys(labels).filter(name => before[name] !== after[name]).map(name => labels[name]) : [];
        const description = before && before.status !== after.status
          ? before.status + ' → ' + after.status
          : before ? changed.length ? 'Updated ' + changed.join(', ') : 'Saved the action' : 'Added the action';
        const time = new Date(event.occurred_at);
        return `<li class="history-row">
          <div><span class="record-meta">${escape(after.id)}</span><strong>${escape(after.action)}</strong>
          <p>${escape(description)}</p></div>
          <div class="history-by"><strong>${escape(event.actor)}</strong><time datetime="${time.toISOString()}">${auditTime.format(time)}</time></div>
        </li>`;
      }).join('')}</ul>` : '<p class="empty">No staff changes recorded yet.</p>'}
    </section>`;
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
  if (identity?.role !== 'editor') return;
  selectedAction = action;
  requestId = action ? undefined : crypto.randomUUID();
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
form.addEventListener('submit',async event => {
  event.preventDefault();
  if (saving) return;
  const action = Object.fromEntries([...new FormData(form)].map(([name,value]) => [name,value.trim()]));
  if (action.status !== 'Complete') action.completed = '';
  const problem = checkAction(action);
  if (problem) {
    formError.textContent = problem;
    formError.hidden = false;
    return;
  }
  const previous = selectedAction;
  const submit = form.querySelector('[type="submit"]');
  saving = true;
  submit.disabled = true;
  formError.hidden = true;
  try {
    const result = previous
      ? await api('actions/' + previous.id,'PATCH',{...action,version:previous.version})
      : await api('actions','POST',{...action,requestId});
    dialog.close();
    if (!previous) {
      search = '';
      statusFilter = 'all';
      window.location.hash = 'follow-ups';
    }
    showWorkspace(result);
    main.querySelector('#report-title, #log-title')?.focus({preventScroll:true});
    toast(previous ? previous.id + ' updated.' : 'Action added.');
  } catch (error) {
    if (error.status === 401) {
      dialog.close();
      showSignIn('Your session ended. Sign in again.');
    } else {
      formError.textContent = error.message;
      formError.hidden = false;
    }
  } finally {
    saving = false;
    submit.disabled = false;
  }
});

signIn.addEventListener('submit',async event => {
  event.preventDefault();
  const submit = signIn.querySelector('[type="submit"]');
  if (submit.disabled) return;
  submit.disabled = true;
  signInError.hidden = true;
  try {
    showWorkspace(await api('session','POST',Object.fromEntries(new FormData(signIn))));
    signIn.reset();
    main.focus({preventScroll:true});
  } catch (error) {
    signInError.textContent = error.message;
    signInError.hidden = false;
  } finally { submit.disabled = false; }
});

document.querySelector('[data-sign-out]').addEventListener('click',async () => {
  if (refreshing || saving) return;
  try {
    await api('session','DELETE');
    showSignIn();
    signIn.elements.username.focus();
  } catch (error) { toast(error.message); }
});
document.querySelector('[data-refresh]').addEventListener('click',loadShared);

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
    workspace.reviewDate = value;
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
  if (!identity || window.location.hash === '#main-content') return;
  refresh();
  window.scrollTo(0,0);
});

loadShared();
