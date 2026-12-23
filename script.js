/* =========================================================
   LEARNPULSE — FRONTEND
   Connected to LearnPulse Backend API v3_3
   Current risk and outreach eligibility come from the API.
   Contacted, reassignment and audit actions remain local demos.
========================================================= */

'use strict';

/* ---------- Configuration ---------- */

const CONFIG = Object.freeze({
  apiUrl: 'https://learnpulse-backend-v3-3.onrender.com/api/v1/risk-data',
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
  Healthy: 'badge-healthy',
  Unknown: 'badge-neutral',
  'Insufficient Data': 'badge-pending'
};

const state = {
  learners: [],
  apiSummary: {},
  apiVersion: 'Unknown',
  user: {
    name: '',
    email: '',
    role: 'Mentor',
    mentorId: CONFIG.defaultMentorId
  },
  contacted: new Set(),
  audit: [],
  page: 'dashboard',
  loadStatus: 'loading'
};

/* ---------- Helpers ---------- */

const $ = (id) => document.getElementById(id);

const setText = (id, value) => {
  const element = $(id);
  if (element) element.textContent = value ?? '';
};

const escapeHTML = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);

const toNumber = (value) => {
  const result = Number.parseFloat(String(value ?? '').replace('%', ''));
  return Number.isFinite(result) ? result : 0;
};

/* Missing values stay missing instead of being shown as 0. */
const toOptionalNumber = (value) =>
  value === null || value === undefined || value === '' ? null : toNumber(value);

const percent = (value) => (value === null ? '—' : `${value}%`);

const normalise = (value) => String(value ?? '').trim().toLowerCase();

const badge = (label, className = 'badge-neutral') =>
  `<span class="badge ${className}">${escapeHTML(label)}</span>`;

const tierBadge = (tier) =>
  badge(tier || 'Unknown', TIER_CLASSES[tier] || 'badge-neutral');

const actionButton = (action, id, label, className = '') =>
  `<button type="button" class="btn btn-small ${className}"
    data-action="${action}" data-id="${escapeHTML(id)}">${label}</button>`;

const learnerCell = (learner) =>
  `<strong>${escapeHTML(learner.id)}</strong>${
    learner.name ? `<br><small>${escapeHTML(learner.name)}</small>` : ''
  }`;

const learnerLabel = (learner) => learner.name || learner.id;

function lastActivity(learner) {
  if (learner.daysInactive !== null && learner.daysInactive !== undefined) {
    return `${learner.daysInactive} ${
      learner.daysInactive === 1 ? 'day' : 'days'
    } ago`;
  }

  return learner.lastActivityDate
    ? new Date(learner.lastActivityDate).toLocaleDateString('en-GB')
    : 'Not available';
}

function renderRows(tableId, list, toRow, emptyMessage) {
  const table = $(tableId);
  if (!table) return;

  const columns = table.closest('table').querySelectorAll('thead th').length;

  if (state.loadStatus === 'loading') {
    emptyMessage = 'Loading learner data...';
  }

  if (state.loadStatus === 'failed') {
    emptyMessage =
      'Could not connect to the LearnPulse backend. Please check your internet connection and try again.';
  }

  table.innerHTML = list.length
    ? list.map((item, index) =>
        `<tr>${toRow(item, index)
          .map((cell) => `<td>${cell}</td>`)
          .join('')}</tr>`
      ).join('')
    : `<tr><td colspan="${columns}" class="table-empty">${
        escapeHTML(emptyMessage)
      }</td></tr>`;
}

/* ---------- Backend learner data ---------- */

/*
  IMPORTANT:
  The current risk tier comes from the backend.
  Historical risk is stored separately and never replaces current risk.
*/

function toLearner(raw) {
  const id = raw.learner_id || raw.id || '';
  const historical = raw.historical_signals || {};

  const rawDaysInactive =
    raw.days_since_last_login ??
    raw.days_since_last_activity ??
    historical.days_since_last_login;

  const daysInactive =
    rawDaysInactive === null || rawDaysInactive === undefined ||
    rawDaysInactive === ''
      ? null
      : toNumber(rawDaysInactive);

  const warningCount =
    raw.warning_signs_count === null ||
    raw.warning_signs_count === undefined
      ? null
      : toNumber(raw.warning_signs_count);

  const backendReasons = Array.isArray(raw.reasons)
    ? raw.reasons.filter(Boolean)
    : [];

  const reasons = backendReasons.length
    ? backendReasons.join('; ')
    : raw.current_queue_exclusion_reason ||
      raw.current_nudge_exclusion_reason ||
      raw.current_assessment_status ||
      raw.recommended_action ||
      'No additional reason supplied by the backend.';

  return {
    ...raw,

    id,
    name: raw.learner_name || raw.name || '',
    track: raw.track || 'Not specified',

    mentorId: raw.assigned_mentor_id || '',
    mentorName: raw.assigned_mentor || '',

    /*
      These activity figures come from historical_signals
      when current activity figures are not supplied.
      They must not be used to calculate current risk.
    */
    logins: toOptionalNumber(
      raw.logins_last_7d ??
      raw.logins_per_week ??
      historical.logins_last_7d
    ),

    forumPosts: toOptionalNumber(
      raw.forum_or_peer_posts_7d ??
      raw.forum_posts ??
      historical.forum_posts_last_7d
    ),

    completion: toOptionalNumber(
      raw.completion_pct ??
      historical.completion_pct
    ),

    daysInactive,
    lastActivityDate: historical.last_activity || raw.last_activity || '',

    enrollmentDays: toNumber(raw.days_enrolled),

    consent: raw.consent_status ||
      raw.learner_nudge_opt_in ||
      'Unknown',

    telemetry: raw.telemetry_status ||
      raw.batch_sync_status ||
      'UNKNOWN',

    insufficientData:
      raw.insufficient_data === true ||
      raw.insufficient_data_flag === true ||
      normalise(raw.current_assessment_status).includes('insufficient'),

    /*
      Current risk is supplied by the backend.
      Do not use historical_risk_tier_v4 here.
    */
    risk: raw.current_risk_tier ||
      raw.risk_tier ||
      'Unknown',

    historicalRisk: raw.historical_risk_tier_v4 ||
      raw.historical_rule_preview?.risk_tier ||
      'Unknown',

    historicalWarningCount:
      raw.historical_rule_preview?.warning_signs_count ?? null,

    warningCount,

    reasons,

    /*
      Both backend eligibility checks must pass.
      Missing or false values are treated as not eligible.
    */
    queueEligible: raw.current_risk_queue_eligible === true,
    outreachEligible: raw.outreach_eligible === true,

    contacted:
      state.contacted.has(id) ||
      raw.outreach_contacted_today === true
  };
}

/* ---------- Data health ---------- */

function getDataHealth(learner) {
  const telemetry = normalise(learner.telemetry);
  const assessment = normalise(learner.current_assessment_status);

  if (
    telemetry.includes('pending_refresh') ||
    assessment.includes('pending refresh')
  ) {
    return 'Pending refresh';
  }

  if (
    learner.insufficientData ||
    assessment.includes('insufficient')
  ) {
    return 'Insufficient data';
  }

  if (
    telemetry.includes('unknown') ||
    telemetry === ''
  ) {
    return 'Unknown';
  }

  return 'Fresh';
}

/* ---------- Selectors ---------- */

const findLearner = (id) =>
  state.learners.find((learner) => learner.id === id);

const getAssignedLearners = () =>
  state.user.role === 'Mentor'
    ? state.learners.filter(
        (learner) => learner.mentorId === state.user.mentorId
      )
    : state.learners;

const byTier = (list, tier) =>
  list.filter((learner) => learner.risk === tier);

const sortByPriority = (list) =>
  [...list].sort((a, b) => {
    const aCount = a.warningCount ?? -1;
    const bCount = b.warningCount ?? -1;

    return bCount - aCount ||
      (b.daysInactive ?? -1) - (a.daysInactive ?? -1);
  });

const canContact = (learner) =>
  learner.risk === 'Critical' &&
  learner.queueEligible &&
  learner.outreachEligible &&
  !learner.contacted;

const matchesSearch = (learner, query, fields = ['id', 'name', 'track']) =>
  !query ||
  fields.map((field) => learner[field] ?? '').join(' ')
    .toLowerCase().includes(query);

const searchQuery = (id) => $(id)?.value.trim().toLowerCase() || '';

function recommendedAction(learner) {
  if (learner.recommended_action) {
    return learner.recommended_action;
  }

  if (getDataHealth(learner) === 'Pending refresh') {
    return 'Await the telemetry refresh. Do not contact or nudge using stale data.';
  }

  if (learner.risk === 'Critical') {
    return 'Prioritise supportive mentor outreach within 72 hours.';
  }

  if (learner.risk === 'Watch') {
    return 'Follow the approved learner nudge workflow.';
  }

  if (learner.risk === 'Unknown') {
    return 'Wait for a valid assessment before classifying this learner.';
  }

  return 'Continue normal learning support.';
}

function outreachStatus(learner) {
  if (learner.contacted) return 'Contacted';

  if (!learner.queueEligible || !learner.outreachEligible) {
    return learner.current_queue_exclusion_reason ||
      'Outreach blocked or unavailable';
  }

  if (learner.risk === 'Critical') {
    return 'Eligible for mentor outreach';
  }

  return 'No mentor outreach currently required';
}

/* ---------- Dashboard ---------- */

function renderDashboard() {
  const assigned = getAssignedLearners();

  const critical = byTier(assigned, 'Critical');
  const watch = byTier(assigned, 'Watch');
  const healthy = byTier(assigned, 'Healthy');

  setText('totalLearners',
    state.user.role === 'Mentor'
      ? assigned.length
      : state.apiSummary.total_records ?? assigned.length
  );

  setText('criticalCount', critical.length);
  setText('priorityCount', critical.length);
  setText('watchCount', watch.length);
  setText('healthyCount', healthy.length);

  const health = assigned.map(getDataHealth);

  const countHealth = (status) =>
    health.filter((item) => item === status).length;

  setText('freshCount', countHealth('Fresh'));
  setText('pendingCount', countHealth('Pending refresh'));
  setText('insufficientCount', countHealth('Insufficient data'));
  setText('unknownCount', countHealth('Unknown'));

  renderRows(
    'dashboardLearners',
    sortByPriority(critical).slice(0, CONFIG.dashboardLimit),
    (learner) => [
      learnerCell(learner),
      escapeHTML(learner.track),
      tierBadge(learner.risk),
      learner.warningCount === null
        ? '—'
        : learner.warningCount,
      lastActivity(learner),
      actionButton('view', learner.id, 'View')
    ],
    'No current Critical learners in this view.'
  );

  renderCapacity();
}

/* ---------- Mentor priority list ---------- */

function renderPriority() {
  const query = searchQuery('prioritySearch');
  const eligibility = $('priorityEligibility')?.value || 'all';

  const list = sortByPriority(
    byTier(getAssignedLearners(), 'Critical')
  )
    .map((learner, index) => ({ learner, rank: index + 1 }))
    .filter(({ learner }) =>
      matchesSearch(learner, query) &&
      (eligibility !== 'eligible' || canContact(learner)) &&
      (
        eligibility !== 'suppressed' ||
        !canContact(learner)
      )
    );

  renderRows('priorityTable', list, ({ learner, rank }) => [
    rank,
    learnerCell(learner),
    escapeHTML(learner.track),
    learner.warningCount === null ? '—' : learner.warningCount,
    lastActivity(learner),
    learner.contacted
      ? badge('Contacted', 'badge-healthy')
      : canContact(learner)
        ? badge('Eligible', 'badge-info')
        : badge('Suppressed', 'badge-critical'),
    actionButton('view', learner.id, 'View details')
  ], 'No current Critical learners match these filters.');
}

/* ---------- Learners ---------- */

function renderLearners() {
  const query = searchQuery('learnerSearch');
  const tier = $('tierFilter')?.value || 'all';
  const track = $('trackFilter')?.value || 'all';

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
    learner.warningCount === null ? '—' : learner.warningCount,
    percent(learner.completion),
    lastActivity(learner),
    escapeHTML(getDataHealth(learner)),
    actionButton('view', learner.id, 'View details')
  ], 'No matching learners found.');

  setText(
    'learnerTableFooter',
    `Showing ${list.length} of ${assigned.length} learners`
  );
}

/* ---------- Learner support ---------- */

function renderSupport() {
  const query = searchQuery('supportSearch');
  const tier = $('supportTier')?.value || 'all';

  const list = getAssignedLearners().filter((learner) =>
    matchesSearch(learner, query) &&
    (tier === 'all' || learner.risk === tier)
  );

  renderRows('supportTable', list, (learner) => [
    learnerCell(learner),
    escapeHTML(learner.track),
    tierBadge(learner.risk),
    percent(learner.completion),
    escapeHTML(learner.reasons),
    escapeHTML(recommendedAction(learner)),
    actionButton('view', learner.id, 'View support details')
  ], 'No matching learners.');
}

/* ---------- Outreach ---------- */

function renderOutreach() {
  const critical = sortByPriority(
    byTier(getAssignedLearners(), 'Critical')
  );

  renderRows('outreachTable', critical, (learner) => [
    learnerCell(learner),
    escapeHTML(learner.track),
    tierBadge(learner.risk),

    canContact(learner)
      ? badge('Eligible', 'badge-info')
      : badge('Blocked', 'badge-critical'),

    learner.contacted
      ? badge('Contacted', 'badge-healthy')
      : badge('Not contacted'),

    canContact(learner)
      ? actionButton(
          'contact',
          learner.id,
          'Mark contacted',
          'btn-primary'
        )
      : `<span class="text-muted">${
          learner.contacted ? 'Already contacted' : 'Not available'
        }</span>`
  ], 'No current Critical learners available for outreach.');
}

/* ---------- Mentor capacity ---------- */

function renderCapacity() {
  const count = state.contacted.size;

  const remaining = Math.max(
    0,
    CONFIG.weeklyMentorCap - count
  );

  const percentage = Math.min(
    100,
    (count / CONFIG.weeklyMentorCap) * 100
  );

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

/* ---------- Programme results ---------- */

/*
  Programme results use the backend's historical breakdown.
  These figures are not current operational risk counts.
*/

function renderResults() {
  const summary = state.apiSummary;
  const historical = summary.historical_breakdown || {};

  setText(
    'resultTotal',
    summary.total_records ?? state.learners.length
  );

  setText('resultCritical', historical.Critical ?? '—');
  setText('resultWatch', historical.Watch ?? '—');
  setText('resultHealthy', historical.Healthy ?? '—');

  // These cards are historical figures, so label them that way.
  const labels = [
    ['Learners in sample', 'Total records in the backend dataset'],
    ['Critical (historical)', 'Not a current risk count'],
    ['Watch (historical)', 'Not a current risk count'],
    ['Healthy (historical)', 'Not a current risk count']
  ];

  $('resultsPage').querySelectorAll('.stats-grid .stat-card')
    .forEach((card, index) => {
      card.querySelector('.stat-top').textContent = labels[index][0];
      card.querySelector('p').textContent = labels[index][1];
    });
}

/* ---------- Reassign learners ---------- */

function renderReassign() {
  const query = searchQuery('reassignSearch');

  const list = state.learners.filter((learner) =>
    (
      learner.risk === 'Critical' ||
      learner.risk === 'Watch'
    ) &&
    matchesSearch(
      learner,
      query,
      ['id', 'name', 'track', 'mentorName', 'mentorId']
    )
  );

  renderRows('reassignTable', list, (learner) => [
    learnerCell(learner),
    escapeHTML(learner.track),
    tierBadge(learner.risk),
    escapeHTML(
      learner.mentorName ||
      learner.mentorId ||
      'Unassigned'
    ),
    '<span class="text-muted">—</span>',
    badge('Manager approval required')
  ], 'No current Critical or Watch learners require reassignment review.');
}

/* ---------- System status ---------- */

function renderSystem() {
  const status = {
    loading: [
      'Connecting to backend API...',
      'Checking',
      'badge-neutral'
    ],
    loaded: [
      'Backend API connected',
      'Connected',
      'badge-healthy'
    ],
    failed: [
      'Backend API connection failed',
      'Failed',
      'badge-critical'
    ]
  }[state.loadStatus];

  setText(
    'systemRecords',
    state.apiSummary.total_records ?? state.learners.length
  );

  setText('csvStatus', status[0]);
  setText('csvStatusBadge', status[1]);

  $('csvStatusBadge').className = `badge ${status[2]}`;

  // Update the existing HTML cards without requiring new IDs.
  const cards = $('systemPage').querySelectorAll('.stats-grid .stat-card');

  if (cards[0]) {
    cards[0].querySelector('h2').textContent = state.apiVersion;
    cards[0].querySelector('p').textContent = 'Connected backend version';
  }

  if (cards[1]) {
    cards[1].querySelector('h2').textContent = 'v3_3';
    cards[1].querySelector('p').textContent = 'Backend API target';
  }

  if (cards[2]) {
    cards[2].querySelector('p').textContent = 'Backend dataset records';
  }

  if (cards[3]) {
    cards[3].querySelector('h2').textContent =
      state.apiSummary.refresh_schedule_wat || '07:00';

    cards[3].querySelector('p').textContent = 'West Africa Time';
  }

  // Update the existing system-check labels and badges.
  const checks = $('systemPage').querySelectorAll('.system-checks .setting-row');

  if (checks[0]) {
    checks[0].querySelector('strong').textContent = 'Backend API data';
  }

  if (checks[1]) {
    const apiBadge = checks[1].querySelector('.badge');

    if (apiBadge) {
      apiBadge.textContent =
        state.loadStatus === 'loaded' ? 'Connected' : 'Not connected';

      apiBadge.className = `badge ${
        state.loadStatus === 'loaded'
          ? 'badge-healthy'
          : 'badge-pending'
      }`;
    }
  }

  if (checks[2]) {
    checks[2].querySelector('strong').textContent = 'Backend risk rules';

    const ruleDescription = checks[2].querySelector('p');
    if (ruleDescription) {
      ruleDescription.textContent = 'Risk classification supplied by API';
    }

    const ruleBadge = checks[2].querySelector('.badge');

    if (ruleBadge) {
      ruleBadge.textContent = 'Backend';
      ruleBadge.className = 'badge badge-healthy';
    }
  }
}

/* ---------- Audit history ---------- */

function renderAudit() {
  const table = $('auditTable');

  table.innerHTML = state.audit.length
    ? state.audit.map((entry) =>
        `<tr>${
          [
            entry.time,
            entry.user,
            entry.role,
            entry.action,
            entry.record
          ].map((value) =>
            `<td>${escapeHTML(value)}</td>`
          ).join('')
        }</tr>`
      ).join('')
    : '<tr><td colspan="5" class="table-empty">No actions recorded in this demo session yet.</td></tr>';
}

/* ---------- Renderers ---------- */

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

const renderCurrentPage = () => {
  RENDERERS[state.page]?.();
};

/* ---------- Local demo actions ---------- */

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
    ['Current risk tier', learner.risk],
    ['Historical risk tier', learner.historicalRisk],
    ['Data health', getDataHealth(learner)],
    ['Assessment status', learner.current_assessment_status || 'Not supplied'],
    ['Completion (historical signal)', percent(learner.completion)],
    ['Historical logins (last 7 days)', learner.logins ?? 'Not supplied'],
    ['Historical forum or peer posts', learner.forumPosts ?? 'Not supplied'],
    ['Last recorded activity', lastActivity(learner)],
    ['Mentor', learner.mentorName || learner.mentorId || 'Not assigned'],
    ['Consent status', learner.consent],
    ['Current outreach eligibility', learner.outreachEligible ? 'Yes' : 'No'],
    ['Current queue eligibility', learner.queueEligible ? 'Yes' : 'No'],
    ['Outreach status', outreachStatus(learner)],
    ['Current warning signs', learner.warningCount ?? 'Not supplied'],
    ['Support reason', learner.reasons],
    ['Recommended action', recommendedAction(learner)]
  ];

  const canUndo =
    state.user.role === 'Mentor' &&
    state.contacted.has(learner.id);

  setText('drawerLearnerId', learner.id);

  $('drawerContent').innerHTML =
    details.map(([label, value]) =>
      `<div class="detail-row">
        <span>${escapeHTML(label)}</span>
        <strong>${escapeHTML(value)}</strong>
      </div>`
    ).join('') +
    (canUndo
      ? `<div class="drawer-actions">${
          actionButton('undo', learner.id, 'Undo Contacted')
        }</div>`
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
    alert(
      `The weekly contact capacity of ${CONFIG.weeklyMentorCap} has been reached in this demo session.`
    );
    return;
  }

  /*
    LOCAL DEMO ONLY:
    No POST endpoint has been supplied for saving outreach to the backend.
  */
  learner.contacted = true;
  state.contacted.add(id);

  addAudit(
    `Marked ${learnerLabel(learner)} as Contacted (local demo only)`,
    learner.id
  );

  renderCurrentPage();
  openLearner(id);
}

function undoContacted(id) {
  const learner = findLearner(id);
  if (!learner) return;

  learner.contacted = false;
  state.contacted.delete(id);

  addAudit(
    `Undid Contacted status (local demo only) for ${learnerLabel(learner)}`,
    learner.id
  );

  renderCurrentPage();
  openLearner(id);
}

/* ---------- Export ---------- */

function exportAssignedLearners() {
  const toCell = (value) =>
    `"${String(value ?? '')
      .replace(/^[=+\-@]/, "'$&")
      .replace(/"/g, '""')}"`;

  const rows = [
    [
      'learner_id',
      'current_risk',
      'historical_risk',
      'data_health',
      'outreach_eligible',
      'reasons'
    ].join(','),

    ...getAssignedLearners().map((learner) => [
      learner.id,
      learner.risk,
      learner.historicalRisk,
      getDataHealth(learner),
      learner.outreachEligible,
      learner.reasons
    ].map(toCell).join(','))
  ];

  const blob = new Blob(
    ['\uFEFF' + rows.join('\n')],
    { type: 'text/csv;charset=utf-8' }
  );

  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'learnpulse-assigned-learners.csv';
  link.click();

  setTimeout(() => URL.revokeObjectURL(link.href), 0);

  addAudit('Exported assigned learner risk data');
}

/* ---------- Navigation ---------- */

function navigateTo(page) {
  if (!PAGE_TITLES[page]) return;

  const link = document.querySelector(
    `.nav-link[data-page="${page}"]`
  );

  if (!link || link.hidden) return;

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
    element.hidden =
      !element.dataset.roles.split(',').includes(state.user.role);
  });

  document.querySelectorAll('.navigation').forEach((nav) => {
    const empty = !nav.querySelector('.nav-link:not([hidden])');

    nav.hidden = empty;

    if (nav.previousElementSibling) {
      nav.previousElementSibling.hidden = empty;
    }
  });
}

/* ---------- Sign in ---------- */

function handleSignIn(event) {
  event.preventDefault();

  const name = $('userName').value.trim();
  const role = $('userRole').value;
  const email = $('userEmail').value.trim();

  if (!name || !role) {
    alert('Please enter your name and select your role.');
    return;
  }

  /*
    This is still demonstration sign-in.
    No authentication endpoint has been supplied.
    Mentor assignment defaults to MNT-01.
  */

  const matchingMentor = state.learners.find((learner) =>
    learner.mentorId.toLowerCase() === name.toLowerCase()
  );

  state.user = {
    name,
    role,
    email,
    mentorId: matchingMentor?.mentorId || CONFIG.defaultMentorId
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

  addAudit('Signed in (frontend demonstration)');

  navigateTo('dashboard');
}

function handleSignOut() {
  addAudit('Signed out');

  closeDrawer();

  $('signInPage').hidden = false;
  $('appLayout').hidden = true;
}

/* ---------- Filters and events ---------- */

function setupEvents() {
  const on = (id, event, handler) => {
    const element = $(id);
    if (element) element.addEventListener(event, handler);
  };

  on('signInForm', 'submit', handleSignIn);
  on('signOutButton', 'click', handleSignOut);
  on('closeDrawer', 'click', closeDrawer);
  on('drawerOverlay', 'click', closeDrawer);
  on('exportButton', 'click', exportAssignedLearners);

  on('menuToggle', 'click', () =>
    $('sidebar').classList.toggle('open')
  );

  const inputFilters = {
    prioritySearch: renderPriority,
    learnerSearch: renderLearners,
    supportSearch: renderSupport,
    reassignSearch: renderReassign
  };

  Object.entries(inputFilters).forEach(([id, render]) => {
    on(id, 'input', render);
  });

  const selectFilters = {
    priorityEligibility: renderPriority,
    tierFilter: renderLearners,
    trackFilter: renderLearners,
    supportTier: renderSupport
  };

  Object.entries(selectFilters).forEach(([id, render]) => {
    on(id, 'change', render);
  });

  const actions = {
    view: openLearner,
    contact: markContacted,
    undo: undoContacted
  };

  document.addEventListener('click', (event) => {
    const target = event.target.closest(
      '[data-page], [data-navigate], [data-action]'
    );

    if (!target) return;

    event.preventDefault();

    const { page, navigate, action, id } = target.dataset;

    if (action && actions[action]) {
      actions[action](id);
    } else {
      navigateTo(page || navigate);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeDrawer();
  });
}

/* ---------- Track filter ---------- */

function fillTrackFilter() {
  const select = $('trackFilter');
  if (!select) return;

  // Remove old track options but preserve "All tracks".
  select.querySelectorAll('option:not([value="all"])')
    .forEach((option) => option.remove());

  const tracks = [
    ...new Set(state.learners.map((learner) => learner.track))
  ].sort();

  select.append(
    ...tracks.map((track) => new Option(track, track))
  );
}

/* ---------- Exam settings ---------- */

function updateExamSettings() {
  const toggle = $('examBumpToggle');
  if (!toggle) return;

  toggle.checked =
    state.apiSummary.exam_window_bump_provisional === true;

  // The exam adjustment remains read-only in this frontend.
  toggle.disabled = true;
}

/* ---------- Load data from backend ---------- */

async function loadLearnerData() {
  state.loadStatus = 'loading';
  renderCurrentPage();

  try {
    const response = await fetch(CONFIG.apiUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json'
      }
    });

    if (!response.ok) {
      throw new Error(
        `Backend request failed. HTTP status: ${response.status}`
      );
    }

    const result = await response.json();

    if (!result.success || !result.data) {
      throw new Error(
        result.message || 'The backend returned an unsuccessful response.'
      );
    }

    const data = result.data;

    if (!Array.isArray(data.learners)) {
      throw new Error('The backend response does not contain a learners array.');
    }

    state.apiSummary = data.summary || {};
    state.apiVersion = data.version || 'Unknown';

    state.learners = data.learners.map(toLearner);

    state.loadStatus = 'loaded';

    fillTrackFilter();
    updateExamSettings();

  } catch (error) {
    console.error('LearnPulse API error:', error);

    state.learners = [];
    state.apiSummary = {};
    state.apiVersion = 'Unavailable';
    state.loadStatus = 'failed';
  }

  renderCurrentPage();
}

/* ---------- Start application ---------- */

setupEvents();
loadLearnerData();