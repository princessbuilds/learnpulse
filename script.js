/* =========================================================
   LEARNPULSE — FRONTEND PROTOTYPE
   Synthetic CSV data | No live backend connection
========================================================= */

'use strict';

const CONFIG = Object.freeze({
  dataFile: './data.csv',
  weeklyMentorCap: 20,
  dashboardLimit: 6,
  defaultMentorId: 'MNT-01'
});

const PAGE_TITLES = {
  dashboard: 'Overview',
  priority: 'Mentor Priority List',
  learners: 'Learners',
  support: 'Learner Support & Progress',
  outreach: 'Log Mentor Outreach',
  capacity: 'Mentor Capacity',
  results: 'Programme Results',
  exam: 'Exam Season Settings',
  reassign: 'Reassign Learners',
  system: 'System Status',
  audit: 'Audit History'
};

const TIER_CLASSES = {
  Critical: 'badge-critical',
  Watch: 'badge-watch',
  Healthy: 'badge-healthy'
};

const state = {
  learners: [],
  user: { name: '', email: '', role: 'Mentor', mentorId: CONFIG.defaultMentorId },
  contacted: new Set(),
  audit: [],
  page: 'dashboard',
  loadStatus: 'loading' // 'loading' | 'loaded' | 'failed'
};

/* ---------- Helpers ---------- */

const $ = (id) => document.getElementById(id);

const setText = (id, value) => { $(id).textContent = value ?? ''; };

const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

const toNumber = (value) => {
  const result = Number.parseFloat(String(value ?? '').replace('%', ''));
  return Number.isFinite(result) ? result : 0;
};

const normalise = (value) => String(value ?? '').trim().toLowerCase();

const isYes = (value) => ['yes', 'true', '1', 'opted in', 'success'].includes(normalise(value));
const isNo = (value) => ['no', 'false', '0', 'opted out'].includes(normalise(value));

const badge = (label, className = 'badge-neutral') =>
  `<span class="badge ${className}">${escapeHTML(label)}</span>`;

const tierBadge = (tier) => badge(tier, TIER_CLASSES[tier]);

const actionButton = (action, id, label, className = '') =>
  `<button type="button" class="btn btn-small ${className}" data-action="${action}" data-id="${escapeHTML(id)}">${label}</button>`;

/* Learner ID, with the name underneath when the data provides one. */
const learnerCell = (learner) =>
  `<strong>${escapeHTML(learner.id)}</strong>${learner.name ? `<br><small>${escapeHTML(learner.name)}</small>` : ''}`;

const learnerLabel = (learner) => learner.name || learner.id;

const lastActivity = (learner) =>
  `${learner.daysInactive} ${learner.daysInactive === 1 ? 'day' : 'days'} ago`;

function renderRows(tableId, list, toRow, emptyMessage) {
  const table = $(tableId);
  const columns = table.closest('table').querySelectorAll('thead th').length;

  if (state.loadStatus === 'loading') emptyMessage = 'Loading...';
  if (state.loadStatus === 'failed') {
    emptyMessage = 'The learner CSV could not be loaded. Check that data.csv is in the same folder as index.html and that the page is served by a web server.';
  }

  table.innerHTML = list.length
    ? list.map((item, index) => `<tr>${toRow(item, index).map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${columns}" class="table-empty">${escapeHTML(emptyMessage)}</td></tr>`;
}

/* ---------- CSV ---------- */

function parseCSV(csv) {
  const rows = [];
  let row = [];
  let cell = '';
  let insideQuotes = false;

  const endRow = () => {
    row.push(cell);
    if (row.some((value) => value.trim() !== '')) rows.push(row);
    row = [];
    cell = '';
  };

  const source = csv.replace(/^\uFEFF/, '');

  for (let i = 0; i < source.length; i++) {
    const char = source[i];

    if (char === '"' && insideQuotes && source[i + 1] === '"') {
      cell += '"';
      i++;
    } else if (char === '"') {
      insideQuotes = !insideQuotes;
    } else if (char === ',' && !insideQuotes) {
      row.push(cell);
      cell = '';
    } else if ((char === '\n' || char === '\r') && !insideQuotes) {
      if (char === '\r' && source[i + 1] === '\n') i++;
      endRow();
    } else {
      cell += char;
    }
  }

  if (cell || row.length) endRow();
  if (!rows.length) return [];

  const headers = rows[0].map((header) => header.trim());

  return rows.slice(1).map((values) => Object.fromEntries(
    headers.map((header, index) => [header, (values[index] ?? '').trim()])
  ));
}

/* ---------- Learner data and risk rules ---------- */

const hasShortHistory = (learner) => learner.insufficientData || learner.enrollmentDays < 7;

const warningSignals = (learner) => [
  learner.logins <= 2 && '2 or fewer logins this week',
  learner.forumPosts === 0 && 'No forum or peer posts',
  learner.completion < 15 && 'Completion below 15%'
].filter(Boolean);

const hasLowEngagement = (learner) =>
  learner.logins >= 3 && learner.logins <= 4 && learner.completion < 30;

function calculateRisk(learner) {
  if (hasShortHistory(learner)) return 'Insufficient Data';

  const count = warningSignals(learner).length;
  if (count >= 2) return 'Critical';
  if (count === 1 || hasLowEngagement(learner)) return 'Watch';
  return 'Healthy';
}

function getReasons(learner) {
  if (hasShortHistory(learner)) return 'Insufficient telemetry history (under 7 days).';

  const reasons = warningSignals(learner);
  if (hasLowEngagement(learner)) reasons.push('3–4 logins with completion below 30%');

  return reasons.join('; ') || 'No active warning signals';
}

function getDataHealth(learner) {
  const sync = learner.telemetry.toUpperCase();

  if (hasShortHistory(learner)) return 'Insufficient data';
  if (sync.includes('UNKNOWN')) return 'Unknown';
  if (sync.includes('PENDING_REFRESH')) return 'Pending refresh';
  return 'Fresh';
}

function toLearner(raw) {
  const id = raw.learner_id || raw.id || '';

  const learner = {
    ...raw,
    id,
    name: raw.learner_name || raw.name || '',
    track: raw.track || 'Not specified',
    logins: toNumber(raw.logins_last_7d ?? raw.logins_per_week),
    forumPosts: toNumber(raw.forum_or_peer_posts_7d ?? raw.forum_posts),
    completion: toNumber(raw.completion_pct),
    daysInactive: toNumber(raw.days_since_last_login ?? raw.days_since_last_activity),
    enrollmentDays: toNumber(raw.days_enrolled),
    mentorId: raw.assigned_mentor_id || '',
    mentorName: raw.assigned_mentor || '',
    consent: raw.learner_nudge_opt_in || 'Unknown',
    insufficientData: isYes(raw.insufficient_data_flag) ||
      normalise(raw.insufficient_data_flag).includes('insufficient'),
    telemetry: raw.batch_sync_status || 'UNKNOWN',
    contacted: state.contacted.has(id) || isYes(raw.outreach_contacted_today)
  };

  const sync = learner.telemetry.toUpperCase();

  learner.outreachEligible =
    !isNo(learner.consent) &&
    !learner.insufficientData &&
    !sync.includes('UNKNOWN') &&
    !sync.includes('PENDING_REFRESH');

  learner.risk = calculateRisk(learner);
  learner.reasons = getReasons(learner);

  return learner;
}

/* ---------- Selectors ---------- */

const findLearner = (id) => state.learners.find((learner) => learner.id === id);

const getAssignedLearners = () => state.user.role === 'Mentor'
  ? state.learners.filter((learner) => learner.mentorId === state.user.mentorId)
  : state.learners;

const byTier = (list, tier) => list.filter((learner) => learner.risk === tier);

const sortByPriority = (list) => [...list].sort((a, b) =>
  warningSignals(b).length - warningSignals(a).length ||
  a.logins - b.logins ||
  b.daysInactive - a.daysInactive
);

const canContact = (learner) =>
  learner.risk === 'Critical' && learner.outreachEligible && !learner.contacted;

const matchesSearch = (learner, query, fields = ['id', 'name', 'track']) =>
  !query || fields.map((field) => learner[field]).join(' ').toLowerCase().includes(query);

const searchQuery = (id) => $(id).value.trim().toLowerCase();

function recommendedAction(learner) {
  if (learner.risk === 'Critical') return 'Prioritise supportive mentor outreach within 72 hours.';
  if (learner.risk === 'Watch') return 'Automated nudge. No mentor call required at this stage.';
  if (learner.risk === 'Insufficient Data') return 'Wait for more telemetry before classifying.';
  return 'Continue normal learning support.';
}

function outreachStatus(learner) {
  if (!learner.outreachEligible) return 'Outreach blocked or unavailable';
  if (learner.contacted) return 'Contacted';
  if (learner.risk === 'Critical') return 'Eligible for mentor outreach';
  return 'No mentor outreach required';
}

/* ---------- Page renderers ---------- */

function renderDashboard() {
  const assigned = getAssignedLearners();
  const critical = byTier(assigned, 'Critical');

  setText('totalLearners', assigned.length);
  setText('criticalCount', critical.length);
  setText('priorityCount', critical.length);
  setText('watchCount', byTier(assigned, 'Watch').length);
  setText('healthyCount', byTier(assigned, 'Healthy').length);

  const health = assigned.map(getDataHealth);
  const countHealth = (status) => health.filter((item) => item === status).length;

  setText('freshCount', countHealth('Fresh'));
  setText('pendingCount', countHealth('Pending refresh'));
  setText('insufficientCount', countHealth('Insufficient data'));
  setText('unknownCount', countHealth('Unknown'));

  renderRows('dashboardLearners', sortByPriority(critical).slice(0, CONFIG.dashboardLimit), (learner) => [
    learnerCell(learner),
    escapeHTML(learner.track),
    tierBadge(learner.risk),
    escapeHTML(learner.reasons),
    lastActivity(learner),
    actionButton('view', learner.id, 'View')
  ], 'No critical learners in this view.');

  renderCapacity();
}

function renderPriority() {
  const query = searchQuery('prioritySearch');
  const eligibility = $('priorityEligibility').value;

  // Rank is assigned before filtering so it stays stable while searching.
  const list = sortByPriority(byTier(getAssignedLearners(), 'Critical'))
    .map((learner, index) => ({ learner, rank: index + 1 }))
    .filter(({ learner }) =>
      matchesSearch(learner, query) &&
      (eligibility !== 'eligible' || canContact(learner)) &&
      (eligibility !== 'suppressed' || !learner.outreachEligible)
    );

  renderRows('priorityTable', list, ({ learner, rank }) => [
    rank,
    learnerCell(learner),
    escapeHTML(learner.track),
    escapeHTML(learner.reasons),
    lastActivity(learner),
    learner.contacted
      ? badge('Contacted', 'badge-healthy')
      : learner.outreachEligible
        ? badge('Eligible', 'badge-info')
        : badge('Suppressed', 'badge-critical'),
    actionButton('view', learner.id, 'View details')
  ], 'No matching critical learners.');
}

function renderLearners() {
  const query = searchQuery('learnerSearch');
  const tier = $('tierFilter').value;
  const track = $('trackFilter').value;
  const assigned = getAssignedLearners();

  const list = assigned.filter((learner) =>
    matchesSearch(learner, query) &&
    (tier === 'all' || learner.risk === tier) &&
    (track === 'all' || learner.track === track)
  );

  renderRows('learnersTable', list, (learner) => [
    learnerCell(learner),
    escapeHTML(learner.track),
    tierBadge(learner.risk),
    escapeHTML(learner.reasons),
    `${learner.completion}%`,
    lastActivity(learner),
    escapeHTML(getDataHealth(learner)),
    actionButton('view', learner.id, 'View details')
  ], 'No matching learners found.');

  setText('learnerTableFooter', `Showing ${list.length} of ${assigned.length} learners`);
}

function renderSupport() {
  const query = searchQuery('supportSearch');
  const tier = $('supportTier').value;

  const list = getAssignedLearners().filter((learner) =>
    matchesSearch(learner, query) && (tier === 'all' || learner.risk === tier)
  );

  renderRows('supportTable', list, (learner) => [
    learnerCell(learner),
    escapeHTML(learner.track),
    tierBadge(learner.risk),
    `${learner.completion}%`,
    escapeHTML(learner.reasons),
    escapeHTML(recommendedAction(learner)),
    actionButton('view', learner.id, 'View support details')
  ], 'No matching learners.');
}

function renderOutreach() {
  renderRows('outreachTable', sortByPriority(byTier(getAssignedLearners(), 'Critical')), (learner) => [
    learnerCell(learner),
    escapeHTML(learner.track),
    tierBadge(learner.risk),
    learner.outreachEligible ? badge('Eligible', 'badge-info') : badge('Blocked', 'badge-critical'),
    learner.contacted ? badge('Contacted', 'badge-healthy') : badge('Not contacted'),
    canContact(learner)
      ? actionButton('contact', learner.id, 'Mark contacted', 'btn-primary')
      : `<span class="text-muted">${learner.contacted ? 'Already contacted' : 'Not available'}</span>`
  ], 'No critical learners in this view.');
}

function renderCapacity() {
  const count = state.contacted.size;
  const remaining = Math.max(0, CONFIG.weeklyMentorCap - count);
  const percentage = Math.min(100, (count / CONFIG.weeklyMentorCap) * 100);
  const message = remaining
    ? `${remaining} contacts remaining this week.`
    : 'Weekly capacity reached.';

  setText('contactedCount', count);
  setText('capacityPageCount', count);
  setText('capacityMessage', message);
  setText('capacityPageMessage', message);
  $('capacityProgress').style.width = `${percentage}%`;
  $('capacityPageProgress').style.width = `${percentage}%`;
}

function renderResults() {
  const { learners } = state;

  setText('resultTotal', learners.length);
  setText('resultCritical', byTier(learners, 'Critical').length);
  setText('resultWatch', byTier(learners, 'Watch').length);
  setText('resultHealthy', byTier(learners, 'Healthy').length);
}

function renderReassign() {
  const query = searchQuery('reassignSearch');

  const list = state.learners.filter((learner) =>
    (learner.risk === 'Critical' || learner.risk === 'Watch') &&
    matchesSearch(learner, query, ['id', 'name', 'track', 'mentorName'])
  );

  renderRows('reassignTable', list, (learner) => [
    learnerCell(learner),
    escapeHTML(learner.track),
    tierBadge(learner.risk),
    escapeHTML(learner.mentorName || learner.mentorId || 'Unassigned'),
    '<span class="text-muted">—</span>',
    badge('Manager approval required')
  ], 'No learners require reassignment review.');
}

function renderSystem() {
  const status = {
    loading: ['Waiting for data...', 'Checking', 'badge-neutral'],
    loaded: ['Local CSV loaded', 'Connected', 'badge-healthy'],
    failed: ['CSV not connected', 'Failed', 'badge-critical']
  }[state.loadStatus];

  setText('systemRecords', state.learners.length);
  setText('csvStatus', status[0]);
  setText('csvStatusBadge', status[1]);
  $('csvStatusBadge').className = `badge ${status[2]}`;
}

function renderAudit() {
  const table = $('auditTable');

  table.innerHTML = state.audit.length
    ? state.audit.map((entry) => `<tr>${
      [entry.time, entry.user, entry.role, entry.action, entry.record]
        .map((value) => `<td>${escapeHTML(value)}</td>`).join('')
    }</tr>`).join('')
    : '<tr><td colspan="5" class="table-empty">No actions recorded in this demo session yet.</td></tr>';
}

/* The exam page is static and read-only, so it needs no renderer. */
const RENDERERS = {
  dashboard: renderDashboard,
  priority: renderPriority,
  learners: renderLearners,
  support: renderSupport,
  outreach: renderOutreach,
  capacity: renderCapacity,
  results: renderResults,
  reassign: renderReassign,
  system: renderSystem,
  audit: renderAudit
};

/* Only the visible page is rendered; others refresh when opened. */
const renderCurrentPage = () => RENDERERS[state.page]?.();

/* ---------- Actions ---------- */

function addAudit(action, record = '—') {
  state.audit.unshift({
    time: new Date().toLocaleString('en-GB'),
    user: state.user.name,
    role: state.user.role,
    action,
    record
  });

  if (state.page === 'audit') renderAudit();
}

function openLearner(id) {
  const learner = findLearner(id);
  if (!learner) return;

  const details = [
    ['Name', learner.name || 'Not provided'],
    ['Track', learner.track],
    ['Risk tier', learner.risk],
    ['Completion', `${learner.completion}%`],
    ['Logins this week', learner.logins],
    ['Forum or peer posts', learner.forumPosts],
    ['Last activity', lastActivity(learner)],
    ['Mentor', learner.mentorName || 'Not assigned'],
    ['Nudge consent', learner.consent],
    ['Outreach status', outreachStatus(learner)],
    ['Warning signs', learner.reasons],
    ['Recommended action', recommendedAction(learner)]
  ];

  const canUndo = state.user.role === 'Mentor' && state.contacted.has(learner.id);

  setText('drawerLearnerId', learner.id);
  $('drawerContent').innerHTML = details.map(([label, value]) =>
    `<div class="detail-row"><span>${label}</span><strong>${escapeHTML(value)}</strong></div>`
  ).join('') + (canUndo
    ? `<div class="drawer-actions">${actionButton('undo', learner.id, 'Undo Contacted')}</div>`
    : '');

  $('drawerOverlay').hidden = false;
  $('learnerDrawer').hidden = false;
  $('closeDrawer').focus();
}

function closeDrawer() {
  $('drawerOverlay').hidden = true;
  $('learnerDrawer').hidden = true;
}

function markContacted(id) {
  const learner = findLearner(id);

  if (!learner || !canContact(learner)) {
    alert('This learner is not currently eligible for mentor outreach.');
    return;
  }

  if (state.contacted.size >= CONFIG.weeklyMentorCap) {
    alert(`The weekly contact capacity of ${CONFIG.weeklyMentorCap} has been reached in this demo session.`);
    return;
  }

  learner.contacted = true;
  state.contacted.add(id);
  addAudit(`Marked ${learnerLabel(learner)} as Contacted`, learner.id);
  renderCurrentPage();
  openLearner(id);
}

function undoContacted(id) {
  const learner = findLearner(id);
  if (!learner) return;

  learner.contacted = false;
  state.contacted.delete(id);
  addAudit(`Undid Contacted status for ${learnerLabel(learner)}`, learner.id);
  renderCurrentPage();
  openLearner(id);
}

/* Assigned learners only; no learner names. */
function exportAssignedLearners() {
  // Prefix formula characters so spreadsheets treat the value as text.
  const toCell = (value) =>
    `"${String(value ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;

  const rows = [
    ['id', 'tier', 'reasons', 'last_activity'].join(','),
    ...getAssignedLearners().map((learner) => [
      learner.id,
      learner.risk,
      learner.reasons,
      learner.last_active_date
    ].map(toCell).join(','))
  ];

  const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');

  link.href = URL.createObjectURL(blob);
  link.download = 'learnpulse-assigned-learners.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);

  addAudit('Exported assigned learner risk data');
}

/* ---------- Navigation and sign in ---------- */

function navigateTo(page) {
  if (!PAGE_TITLES[page]) return;

  // Respect the roles declared on the sidebar link.
  const link = document.querySelector(`.nav-link[data-page="${page}"]`);
  if (link.hidden) return;

  state.page = page;

  document.querySelectorAll('.page-section').forEach((section) => {
    section.hidden = section.id !== `${page}Page`;
  });

  document.querySelectorAll('.nav-link').forEach((item) => {
    item.classList.toggle('active', item === link);
  });

  setText('breadcrumbTitle', PAGE_TITLES[page]);
  $('sidebar').classList.remove('open');
  closeDrawer();
  renderCurrentPage();
  window.scrollTo(0, 0);
}

function applyRoleNavigation() {
  document.querySelectorAll('[data-roles]').forEach((element) => {
    element.hidden = !element.dataset.roles.split(',').includes(state.user.role);
  });

  // Hide section headings that have no visible links.
  document.querySelectorAll('.navigation').forEach((nav) => {
    const empty = !nav.querySelector('.nav-link:not([hidden])');
    nav.hidden = empty;
    nav.previousElementSibling.hidden = empty;
  });
}

function handleSignIn(event) {
  event.preventDefault();

  const name = $('userName').value.trim();
  const role = $('userRole').value;

  if (!name || !role) {
    alert('Please enter your name and select your role.');
    return;
  }

  // Demo mapping for the sample CSV. A real application would get this
  // from authenticated API data.
  const match = state.learners.find((learner) =>
    learner.mentorName.toLowerCase().includes(name.toLowerCase())
  );

  state.user = {
    name,
    role,
    email: $('userEmail').value.trim(),
    mentorId: match?.mentorId || CONFIG.defaultMentorId
  };

  const initial = name.charAt(0).toUpperCase();

  setText('profileName', name);
  setText('profileRole', role);
  setText('profileAvatar', initial);
  setText('topAvatar', initial);
  setText('welcomeHeading', `Welcome back, ${name} 👋`);

  $('signInForm').reset();
  $('signInPage').hidden = true;
  $('appLayout').hidden = false;

  applyRoleNavigation();
  addAudit('Signed in');
  navigateTo('dashboard');
}

function handleSignOut() {
  addAudit('Signed out');
  closeDrawer();
  $('signInPage').hidden = false;
  $('appLayout').hidden = true;
}

/* ---------- Events ---------- */

function setupEvents() {
  const on = (id, event, handler) => $(id).addEventListener(event, handler);

  on('signInForm', 'submit', handleSignIn);
  on('signOutButton', 'click', handleSignOut);
  on('closeDrawer', 'click', closeDrawer);
  on('drawerOverlay', 'click', closeDrawer);
  on('exportButton', 'click', exportAssignedLearners);
  on('menuToggle', 'click', () => $('sidebar').classList.toggle('open'));

  const filters = {
    prioritySearch: renderPriority,
    priorityEligibility: renderPriority,
    learnerSearch: renderLearners,
    tierFilter: renderLearners,
    trackFilter: renderLearners,
    supportSearch: renderSupport,
    supportTier: renderSupport,
    reassignSearch: renderReassign
  };

  Object.entries(filters).forEach(([id, render]) => on(id, 'input', render));

  const actions = { view: openLearner, contact: markContacted, undo: undoContacted };

  // One delegated listener covers navigation and all generated buttons.
  document.addEventListener('click', (event) => {
    const target = event.target.closest('[data-page], [data-navigate], [data-action]');
    if (!target) return;

    event.preventDefault();

    const { page, navigate, action, id } = target.dataset;
    if (action) actions[action](id);
    else navigateTo(page || navigate);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeDrawer();
  });
}

/* ---------- Start ---------- */

function fillTrackFilter() {
  const tracks = [...new Set(state.learners.map((learner) => learner.track))].sort();
  $('trackFilter').append(...tracks.map((track) => new Option(track, track)));
}

async function loadLearnerData() {
  try {
    const response = await fetch(CONFIG.dataFile);
    if (!response.ok) throw new Error(`Could not load data.csv (HTTP ${response.status})`);

    state.learners = parseCSV(await response.text()).map(toLearner);
    if (!state.learners.length) throw new Error('The CSV file has no learner records.');

    state.loadStatus = 'loaded';
    fillTrackFilter();
  } catch (error) {
    console.error(error);
    state.loadStatus = 'failed';
  }

  renderCurrentPage();
}

// The script is at the end of <body>, so the DOM is already available.
setupEvents();
loadLearnerData();