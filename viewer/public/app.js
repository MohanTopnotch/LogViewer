const TECHNOLOGY_OPTIONS = [
  { key: 'dotnet', label: '.NET (Serilog / Bracketed)' },
  { key: 'java', label: 'Java (Logback / Log4j)' },
  { key: 'catalina', label: 'Java Tomcat / Catalina (JULI)' },
  { key: 'log4j_bracketed', label: 'Java Log4j Bracketed ([time] [level])' },
  { key: 'json', label: 'JSON Lines' },
  { key: 'python', label: 'Python (logging / Django / FastAPI)' },
  { key: 'php', label: 'PHP / Laravel (Monolog)' },
  { key: 'php_block', label: 'PHP / Payroll Block Error Log' },
  { key: 'nodejs', label: 'Node.js (Winston / Console)' },
  { key: 'logfmt', label: 'Go / Ruby (Logfmt key=value)' },
  { key: 'nginx', label: 'Nginx Error Log' },
  { key: 'access', label: 'HTTP Access Log (Nginx / Apache)' },
  { key: 'syslog', label: 'Linux Syslog / Systemd / DB' },
  { key: 'pipe', label: 'Pipe-Delimited (NLog)' },
];

const state = {
  user: null,
  apps: [],
  selectedAppId: '',
  files: [],
  selectedFile: '',
  entries: [],
  summary: null,
  recentErrors: [],
  showErrorHighlights: false,
  groupSimilar: false,
  clustersData: null,
  page: 1,
  pageSize: 50,
  hasMore: false,
  loading: false,
  selectedLevel: 'ALL',
  sortOrder: 'desc', // 'desc' = Latest First, 'asc' = Oldest First
  currentDetailEntry: null,
};

// DOM references
const loginView = document.getElementById('login-view');
const appView = document.getElementById('app-view');
const loginForm = document.getElementById('login-form');
const loginUsername = document.getElementById('login-username');
const loginPassword = document.getElementById('login-password');
const loginError = document.getElementById('login-error');

const userDisplay = document.getElementById('user-display');
const btnLogout = document.getElementById('btn-logout');

const techInfoWrap = document.getElementById('tech-info-wrap');
const btnTechInfo = document.getElementById('btn-tech-info');
const techInfoPopover = document.getElementById('tech-info-popover');
const infoTechGrid = document.getElementById('info-tech-grid');

const btnConfigSource = document.getElementById('btn-config-source');
const selectFile = document.getElementById('select-file');
const btnSearch = document.getElementById('btn-search');
const inputFrom = document.getElementById('input-from');
const inputFromTime = document.getElementById('input-from-time');
const inputTo = document.getElementById('input-to');
const inputToTime = document.getElementById('input-to-time');
const btnSortOrder = document.getElementById('btn-sort-order');
const btnClearFilters = document.getElementById('btn-clear-filters');
const levelChips = Array.from(document.querySelectorAll('.level-chip'));

const errorBanner = document.getElementById('error-banner');
const statusBar = document.getElementById('status-bar');
const statusMeta = document.getElementById('status-meta');
const statusCount = document.getElementById('status-count');
const summaryPanel = document.getElementById('summary-panel');
const summaryPills = document.getElementById('summary-pills');
const btnToggleClusters = document.getElementById('btn-toggle-clusters');
const btnToggleErrors = document.getElementById('btn-toggle-errors');
const errorHighlightsList = document.getElementById('error-highlights-list');
const clustersPanel = document.getElementById('clusters-panel');
const clustersHeader = document.getElementById('clusters-header');
const btnAiSummarize = document.getElementById('btn-ai-summarize');
const clustersAiBox = document.getElementById('clusters-ai-box');
const clustersList = document.getElementById('clusters-list');
const tableContainer = document.getElementById('table-container');
const logTbody = document.getElementById('log-tbody');
const pagingBar = document.getElementById('paging-bar');
const pagingInfo = document.getElementById('paging-info');
const btnPageFirst = document.getElementById('btn-page-first');
const btnPagePrev = document.getElementById('btn-page-prev');
const pageNumbers = document.getElementById('page-numbers');
const btnPageNext = document.getElementById('btn-page-next');
const selectPageSize = document.getElementById('select-page-size');

const detailBackdrop = document.getElementById('detail-backdrop');
const detailLevelBadge = document.getElementById('detail-level-badge');
const detailTime = document.getElementById('detail-time');
const detailThread = document.getElementById('detail-thread');
const detailLogger = document.getElementById('detail-logger');
const detailLine = document.getElementById('detail-line');
const detailInsight = document.getElementById('detail-insight');
const detailInsightTitle = document.getElementById('detail-insight-title');
const detailInsightSummary = document.getElementById('detail-insight-summary');
const detailInsightCause = document.getElementById('detail-insight-cause');
const detailInsightWhere = document.getElementById('detail-insight-where');
const btnAiExplain = document.getElementById('btn-ai-explain');
const detailAiResult = document.getElementById('detail-ai-result');
const detailMessage = document.getElementById('detail-message');
const detailStackSection = document.getElementById('detail-stack-section');
const detailStack = document.getElementById('detail-stack');
const detailExtraSection = document.getElementById('detail-extra-section');
const detailExtra = document.getElementById('detail-extra');
const btnCloseDetail = document.getElementById('btn-close-detail');
const btnCopyMessage = document.getElementById('btn-copy-message');
const btnCopyStack = document.getElementById('btn-copy-stack');

// Config Server / Path modal references
const configBackdrop = document.getElementById('config-backdrop');
const configForm = document.getElementById('config-form');
const cfgAppName = document.getElementById('cfg-app-name');
const cfgAgentUrl = document.getElementById('cfg-agent-url');
const cfgAgentAppId = document.getElementById('cfg-agent-app-id');
const cfgLogDir = document.getElementById('cfg-log-dir');
const cfgLogDirHint = document.getElementById('cfg-log-dir-hint');
const cfgFilePattern = document.getElementById('cfg-file-pattern');
const cfgFormatSelect = document.getElementById('cfg-format-select');
const cfgCustomWrap = document.getElementById('cfg-custom-wrap');
const cfgCustomPattern = document.getElementById('cfg-custom-pattern');
const cfgApiToken = document.getElementById('cfg-api-token');
const configError = document.getElementById('config-error');
const btnCloseConfig = document.getElementById('btn-close-config');
const btnCancelConfig = document.getElementById('btn-cancel-config');
const btnSubmitConfig = document.getElementById('btn-submit-config');

let initialCfgState = null;
let autoSyncToDate = false;
let entriesAbortController = null;
let entriesRequestSeq = 0;
let summaryAbortController = null;
let summaryCacheKey = '';

function showError(msg) {
  errorBanner.textContent = msg;
  errorBanner.classList.remove('hidden');
}

function clearError() {
  errorBanner.textContent = '';
  errorBanner.classList.add('hidden');
}

function formatBytes(bytes) {
  if (bytes === undefined || bytes === null) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function levelClass(level) {
  const up = (level || 'INFO').toUpperCase();
  if (up === 'ERROR' || up === 'FATAL' || up === 'CRITICAL') return 'error';
  if (up === 'WARN' || up === 'WARNING') return 'warn';
  if (up === 'DEBUG' || up === 'TRACE') return 'debug';
  if (up === 'RAW') return 'raw';
  return 'info';
}

function extractExceptionHeadline(stackTrace) {
  if (!stackTrace) return '';
  const lines = stackTrace.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return '';
  const causedBy = lines.find((l) => l.startsWith('Caused by:') || l.startsWith('--->'));
  if (causedBy && causedBy !== lines[0]) {
    return `${lines[0]} (${causedBy})`;
  }
  return lines[0];
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (res.status === 401 && !url.startsWith('/api/auth/login')) {
    showLoginScreen();
    throw new Error('Session expired. Please sign in again.');
  }
  if (!res.ok) {
    throw new Error(data?.message || `Request failed with HTTP ${res.status}`);
  }
  return data;
}

function showLoginScreen() {
  state.user = null;
  state.selectedAppId = '';
  state.selectedFile = '';
  state.entries = [];
  state.summary = null;
  state.recentErrors = [];
  summaryCacheKey = '';
  exitClustersView();
  summaryPanel.classList.add('hidden');
  statusBar.classList.add('hidden');
  appView.classList.add('hidden');
  loginView.classList.remove('hidden');
  loginPassword.value = '';
  loginError.classList.add('hidden');
}

function showAppScreen(user) {
  state.user = user;
  userDisplay.textContent = `${user.displayName} (${user.role})`;
  btnConfigSource.classList.toggle('hidden', user.role !== 'admin');
  btnConfigSource.disabled = !state.selectedAppId;
  loginView.classList.add('hidden');
  appView.classList.remove('hidden');
}

function setLevelFilter(level) {
  state.selectedLevel = level;
  for (const c of levelChips) {
    c.classList.toggle('active', c.dataset.level === level);
  }
}

// Supported Technologies Info Popover
function renderTechInfoBadges() {
  infoTechGrid.innerHTML = '';
  for (const opt of TECHNOLOGY_OPTIONS) {
    const span = document.createElement('span');
    span.className = 'info-tech-badge';
    span.textContent = opt.label;
    infoTechGrid.appendChild(span);
  }
}

btnTechInfo.addEventListener('click', (e) => {
  e.stopPropagation();
  const isHidden = techInfoPopover.classList.contains('hidden');
  techInfoPopover.classList.toggle('hidden', !isHidden);
  btnTechInfo.setAttribute('aria-expanded', String(isHidden));
});

document.addEventListener('click', (e) => {
  if (!techInfoWrap.contains(e.target) && !techInfoPopover.classList.contains('hidden')) {
    techInfoPopover.classList.add('hidden');
    btnTechInfo.setAttribute('aria-expanded', 'false');
  }
});

function buildDateBoundaryIso(dateValue, timeValue, isEnd) {
  if (!dateValue) return '';
  let timePart = (timeValue || '').trim();
  if (!timePart) {
    timePart = isEnd ? '23:59:59.999' : '00:00:00';
  } else {
    if (/^\d{2}:\d{2}$/.test(timePart)) {
      timePart = isEnd ? `${timePart}:59.999` : `${timePart}:00`;
    } else if (isEnd && /^\d{2}:\d{2}:\d{2}$/.test(timePart)) {
      timePart = `${timePart}.999`;
    }
  }
  const combined = `${dateValue}T${timePart}`;
  const ms = Date.parse(combined);
  return Number.isNaN(ms) ? combined : new Date(ms).toISOString();
}

function buildFilterQueryParams() {
  const params = new URLSearchParams();
  if (state.selectedLevel && state.selectedLevel !== 'ALL') {
    params.set('level', state.selectedLevel);
  }
  if (inputFrom.value) {
    params.set('from', buildDateBoundaryIso(inputFrom.value, inputFromTime?.value, false));
  }
  if (inputTo.value) {
    params.set('to', buildDateBoundaryIso(inputTo.value, inputToTime?.value, true));
  }
  return params;
}

function getLocalTodayYmd() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function fileBaseWithoutDate(file) {
  if (!file || !file.name) return '';
  if (!file.fileDate) return file.name.toLowerCase();
  const escaped = file.fileDate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return file.name.replace(new RegExp(`[._-]?${escaped}`), '').toLowerCase();
}

function findMatchingDatedFile(baseName, dateStr) {
  if (!baseName || !dateStr) return null;
  return state.files.find((f) => f.fileDate === dateStr && fileBaseWithoutDate(f) === baseName) || null;
}

function syncFileToDateRange() {
  if (!state.selectedAppId || state.files.length === 0) return false;
  const fromDate = inputFrom.value;
  const toDate = inputTo.value;

  if (!state.selectedFile) {
    state.selectedFile = state.files.length > 1 ? '__ALL__' : state.files[0].name;
    selectFile.value = state.selectedFile;
    return true;
  }

  if ((fromDate || toDate) && state.selectedFile !== '__ALL__' && state.files.length > 1) {
    const currentFile = state.files.find((f) => f.name === state.selectedFile);
    if (currentFile?.fileDate) {
      const isMultiDayRange = Boolean(fromDate && toDate && fromDate !== toDate);
      const outOfRange =
        (fromDate && currentFile.fileDate < fromDate) || (toDate && currentFile.fileDate > toDate);
      if (isMultiDayRange || outOfRange) {
        const sameDay = fromDate && toDate && fromDate === toDate ? fromDate : !toDate ? fromDate : '';
        const match = sameDay ? findMatchingDatedFile(fileBaseWithoutDate(currentFile), sameDay) : null;
        state.selectedFile = match ? match.name : '__ALL__';
        selectFile.value = state.selectedFile;
      }
    }
  }

  return true;
}

function ensureFileSelectedForFilter() {
  return syncFileToDateRange();
}

function getSummaryCacheKey() {
  return [
    state.selectedAppId || '',
    state.selectedFile || '',
    inputFrom.value || '',
    inputFromTime?.value || '',
    inputTo.value || '',
    inputToTime?.value || '',
  ].join('|');
}

function buildRecentErrors(entries) {
  const recentErrors = [];
  for (const entry of entries || []) {
    if (levelClass(entry.level) === 'error') {
      recentErrors.push({
        ...entry,
        exceptionHeadline: extractExceptionHeadline(entry.stackTrace),
      });
      if (recentErrors.length >= 15) break;
    }
  }
  return recentErrors;
}

async function refreshSummaryCounts(targetKey, currentPageEntries) {
  if (!state.selectedAppId || !state.selectedFile) return;

  if (summaryAbortController) {
    summaryAbortController.abort();
  }
  summaryAbortController = new AbortController();
  const signal = summaryAbortController.signal;

  const isAllMerged = state.selectedFile === '__ALL__';
  const summaryBaseUrl = isAllMerged
    ? `/api/apps/${encodeURIComponent(state.selectedAppId)}/summary`
    : `/api/apps/${encodeURIComponent(state.selectedAppId)}/files/${encodeURIComponent(state.selectedFile)}/summary`;
  const entriesBaseUrl = isAllMerged
    ? `/api/apps/${encodeURIComponent(state.selectedAppId)}/entries`
    : `/api/apps/${encodeURIComponent(state.selectedAppId)}/files/${encodeURIComponent(state.selectedFile)}/entries`;

  const dateParams = new URLSearchParams();
  if (inputFrom.value) dateParams.set('from', buildDateBoundaryIso(inputFrom.value, inputFromTime?.value, false));
  if (inputTo.value) dateParams.set('to', buildDateBoundaryIso(inputTo.value, inputToTime?.value, true));
  const summaryQs = dateParams.toString() ? `?${dateParams.toString()}` : '';

  try {
    const summaryData = await apiFetch(`${summaryBaseUrl}${summaryQs}`, { signal });
    if (getSummaryCacheKey() !== targetKey) return;

    const totalErrors = Number(summaryData.error) || 0;
    let recentErrors = [];
    if (totalErrors > 0) {
      if (state.selectedLevel === 'ERROR' && state.page === 1) {
        recentErrors = buildRecentErrors(currentPageEntries);
      } else {
        const errParams = new URLSearchParams(dateParams);
        errParams.set('level', 'ERROR');
        errParams.set('page', '1');
        errParams.set('pageSize', '15');
        const errData = await apiFetch(`${entriesBaseUrl}?${errParams.toString()}`, { signal });
        if (getSummaryCacheKey() !== targetKey) return;
        recentErrors = buildRecentErrors(errData.entries || []);
      }
    }

    summaryCacheKey = targetKey;
    state.summary = {
      allCount: Number(summaryData.total) || 0,
      infoCount: Number(summaryData.info) || 0,
      errorCount: totalErrors,
      warnCount: Number(summaryData.warn) || 0,
      loading: false,
    };
    state.recentErrors = recentErrors;
    renderSummaryPanel();
    if (state.entries.length > 0) {
      const startIdx = (state.page - 1) * state.pageSize + 1;
      const endIdx = startIdx + state.entries.length - 1;
      renderPagination(startIdx, endIdx);
    }
  } catch (err) {
    if (err?.name === 'AbortError') return;
  }
}

function getExactTotalForActiveLevel() {
  const currentKey = getSummaryCacheKey();
  if (!state.summary || summaryCacheKey !== currentKey || state.summary.loading) return null;
  if (state.selectedLevel === 'INFO') return state.summary.infoCount;
  if (state.selectedLevel === 'ERROR') return state.summary.errorCount;
  if (state.selectedLevel === 'WARN') return state.summary.warnCount;
  return state.summary.allCount;
}

function renderSummaryPanel() {
  if (!state.selectedFile || (state.entries.length === 0 && !state.summary)) {
    summaryPanel.classList.add('hidden');
    return;
  }

  const currentKey = getSummaryCacheKey();
  const hasScopedSummary = Boolean(state.summary && summaryCacheKey === currentKey && !state.summary.loading);
  const pageErrors = buildRecentErrors(state.entries);
  const recentErrors = hasScopedSummary ? state.recentErrors : pageErrors;

  summaryPanel.classList.remove('hidden');
  summaryPills.innerHTML = '';

  const allLabel = hasScopedSummary
    ? `All: ${state.summary.allCount.toLocaleString()}`
    : 'All: …';
  const infoLabel = hasScopedSummary
    ? `Info: ${state.summary.infoCount.toLocaleString()}`
    : 'Info: …';
  const errLabel = hasScopedSummary
    ? `Errors: ${state.summary.errorCount.toLocaleString()}`
    : 'Errors: …';
  const warnLabel = hasScopedSummary
    ? `Warnings: ${state.summary.warnCount.toLocaleString()}`
    : 'Warnings: …';

  const pillConfigs = [
    { label: allLabel, cls: 'pill-all', level: 'ALL' },
    { label: infoLabel, cls: 'pill-info', level: 'INFO' },
    { label: errLabel, cls: 'pill-error', level: 'ERROR' },
    { label: warnLabel, cls: 'pill-warn', level: 'WARN' },
  ];

  for (const cfg of pillConfigs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `summary-pill ${cfg.cls}`;
    btn.textContent = cfg.label;
    btn.title = `Click to filter by ${cfg.level}`;
    btn.addEventListener('click', () => {
      setLevelFilter(cfg.level);
      loadEntries(1);
    });
    summaryPills.appendChild(btn);
  }

  if (recentErrors && recentErrors.length > 0) {
    btnToggleClusters.classList.remove('hidden');
    btnToggleClusters.classList.toggle('active', state.groupSimilar);
    btnToggleClusters.textContent = state.groupSimilar ? 'Show All Rows' : 'Group Similar Errors';

    btnToggleErrors.classList.remove('hidden');
    btnToggleErrors.textContent = state.showErrorHighlights
      ? `Hide Error Highlights (${recentErrors.length})`
      : `Show Error Highlights (${recentErrors.length})`;

    if (state.showErrorHighlights) {
      errorHighlightsList.classList.remove('hidden');
      errorHighlightsList.innerHTML = '';
      for (const errEntry of recentErrors) {
        const card = document.createElement('div');
        card.className = 'error-card';
        card.title = 'Click to inspect full error message and stack trace';

        const top = document.createElement('div');
        top.className = 'error-card-top';
        const loggerSpan = document.createElement('span');
        loggerSpan.className = 'error-card-logger';
        loggerSpan.textContent = errEntry.logger || '(unknown logger)';
        const timeSpan = document.createElement('span');
        timeSpan.className = 'mono';
        timeSpan.textContent = errEntry.time || '';
        top.appendChild(loggerSpan);
        top.appendChild(timeSpan);

        const msgDiv = document.createElement('div');
        msgDiv.className = 'error-card-msg';
        msgDiv.textContent = errEntry.message || '';

        card.appendChild(top);
        card.appendChild(msgDiv);

        const cause = errEntry.exceptionHeadline || extractExceptionHeadline(errEntry.stackTrace);
        if (cause) {
          const causeDiv = document.createElement('div');
          causeDiv.className = 'error-card-cause';
          causeDiv.textContent = cause;
          card.appendChild(causeDiv);
        }

        card.addEventListener('click', () => openDetailModal(errEntry));
        errorHighlightsList.appendChild(card);
      }
    } else {
      errorHighlightsList.classList.add('hidden');
    }
  } else {
    const hasWarningsOrInfo =
      hasScopedSummary && ((state.summary.warnCount || 0) > 0 || (state.summary.infoCount || 0) > 0);
    if (hasWarningsOrInfo) {
      btnToggleClusters.classList.remove('hidden');
      btnToggleClusters.classList.toggle('active', state.groupSimilar);
      btnToggleClusters.textContent = state.groupSimilar ? 'Show All Rows' : 'Group Similar Errors';
    } else {
      btnToggleClusters.classList.add('hidden');
    }
    btnToggleErrors.classList.add('hidden');
    errorHighlightsList.classList.add('hidden');
  }
}

async function loadClustersView() {
  if (!state.selectedAppId || !state.selectedFile) return;

  tableContainer.classList.add('hidden');
  pagingBar.classList.add('hidden');
  clustersPanel.classList.remove('hidden');
  clustersHeader.textContent = 'Grouping similar errors and warnings...';
  clustersAiBox.classList.add('hidden');
  clustersAiBox.innerHTML = '';
  clustersList.innerHTML = '';

  try {
    const params = new URLSearchParams();
    if (state.selectedLevel && state.selectedLevel !== 'ALL') {
      params.set('level', state.selectedLevel);
    }
    if (inputFrom.value) {
      params.set('from', buildDateBoundaryIso(inputFrom.value, inputFromTime?.value, false));
    }
    if (inputTo.value) {
      params.set('to', buildDateBoundaryIso(inputTo.value, inputToTime?.value, true));
    }
    const qs = params.toString() ? `?${params.toString()}` : '';
    const isAllMerged = state.selectedFile === '__ALL__';
    const url = isAllMerged
      ? `/api/apps/${encodeURIComponent(state.selectedAppId)}/clusters${qs}`
      : `/api/apps/${encodeURIComponent(state.selectedAppId)}/files/${encodeURIComponent(state.selectedFile)}/clusters${qs}`;
    const data = await apiFetch(url);
    state.clustersData = data;
    renderClustersView(data);
  } catch (err) {
    clustersHeader.textContent = '';
    showError(err.message);
  }
}

function renderClustersView(data) {
  const clusters = data?.clusters || [];
  const scanned = Number(data?.scannedEntries) || 0;
  const moreNote = data?.hasMoreEntries ? ' (most recent 500 matching entries)' : '';
  clustersHeader.textContent = `Grouped ${scanned.toLocaleString()} occurrences${moreNote} into ${clusters.length.toLocaleString()} distinct incident${clusters.length === 1 ? '' : 's'}. Click any incident to inspect full stack trace and explanation.`;

  clustersList.innerHTML = '';
  if (clusters.length === 0) {
    const emptyDiv = document.createElement('div');
    emptyDiv.className = 'cluster-empty';
    emptyDiv.textContent = 'No matching errors or warnings found to group for the current filters.';
    clustersList.appendChild(emptyDiv);
    return;
  }

  for (const cluster of clusters) {
    const card = document.createElement('div');
    card.className = `cluster-card cluster-${cluster.levelClass || 'error'}`;
    card.title = 'Click to view latest occurrence details, Root Cause, and Stack Trace';

    const top = document.createElement('div');
    top.className = 'cluster-card-top';

    const leftMeta = document.createElement('div');
    leftMeta.className = 'cluster-title-group';

    const badge = document.createElement('span');
    badge.className = `badge badge-${cluster.levelClass || 'error'}`;
    badge.textContent = cluster.level || 'ERROR';
    leftMeta.appendChild(badge);

    const titleEl = document.createElement('span');
    titleEl.className = 'cluster-title';
    titleEl.textContent = cluster.title;
    leftMeta.appendChild(titleEl);

    const hitsEl = document.createElement('span');
    hitsEl.className = 'cluster-hits-badge';
    hitsEl.textContent = `${cluster.count.toLocaleString()} ${cluster.count === 1 ? 'hit' : 'hits'}`;

    top.appendChild(leftMeta);
    top.appendChild(hitsEl);
    card.appendChild(top);

    const metaLine = document.createElement('div');
    metaLine.className = 'cluster-meta-line';
    const parts = [
      `First seen: ${cluster.firstSeen}`,
      `Latest: ${cluster.latestSeen}`,
    ];
    if (cluster.logger) parts.push(`Logger: ${cluster.logger}`);
    if (cluster.sourceFiles && cluster.sourceFiles.length > 0) {
      parts.push(`Files: ${cluster.sourceFiles.slice(0, 3).join(', ')}${cluster.sourceFiles.length > 3 ? ` (+${cluster.sourceFiles.length - 3})` : ''}`);
    }
    metaLine.textContent = parts.join(' • ');
    card.appendChild(metaLine);

    if (cluster.template && cluster.template !== cluster.title) {
      const tmpl = document.createElement('div');
      tmpl.className = 'cluster-template mono';
      tmpl.textContent = cluster.template;
      card.appendChild(tmpl);
    }

    card.addEventListener('click', () => {
      if (cluster.sampleEntry) {
        openDetailModal(cluster.sampleEntry);
      }
    });
    clustersList.appendChild(card);
  }
}

function exitClustersView() {
  state.groupSimilar = false;
  state.clustersData = null;
  clustersPanel.classList.add('hidden');
  tableContainer.classList.remove('hidden');
  if (state.entries.length > 0) {
    pagingBar.classList.remove('hidden');
  }
  btnToggleClusters.classList.remove('active');
  btnToggleClusters.textContent = 'Group Similar Errors';
}

function renderEmptyTable(message) {
  logTbody.innerHTML = '';
  const tr = document.createElement('tr');
  tr.className = 'empty-row';
  const td = document.createElement('td');
  td.colSpan = 4;
  td.textContent = message;
  tr.appendChild(td);
  logTbody.appendChild(tr);
  pagingBar.classList.add('hidden');
}

function setMetaChips(container, chips) {
  container.innerHTML = '';
  for (const item of chips) {
    const span = document.createElement('span');
    span.className = `meta-chip${item.cls ? ` ${item.cls}` : ''}`;
    if (item.title) span.title = item.title;
    if (item.label) {
      const strong = document.createElement('strong');
      strong.textContent = item.label;
      span.appendChild(strong);
    }
    if (item.value) {
      const text = document.createTextNode(item.label ? ` ${item.value}` : item.value);
      span.appendChild(text);
    }
    container.appendChild(span);
  }
}

function createLogRowElement(entry, positionTag = '') {
  const cls = levelClass(entry.level);
  const tr = document.createElement('tr');
  tr.className = `log-row row-${cls}`;

  const tdTime = document.createElement('td');
  tdTime.className = 'cell-time';
  tdTime.title = entry.time || '';

  const timeWrap = document.createElement('div');
  timeWrap.className = 'cell-time-wrap';

  const timeSpan = document.createElement('span');
  timeSpan.className = 'cell-time-text';
  timeSpan.textContent = entry.time || (entry.raw ? '—' : '');
  timeWrap.appendChild(timeSpan);

  if (positionTag === 'latest') {
    const pill = document.createElement('span');
    pill.className = 'pos-pill pos-pill-latest';
    pill.textContent = 'LATEST';
    timeWrap.appendChild(pill);
  } else if (positionTag === 'oldest') {
    const pill = document.createElement('span');
    pill.className = 'pos-pill pos-pill-oldest';
    pill.textContent = 'OLDEST';
    timeWrap.appendChild(pill);
  }

  tdTime.appendChild(timeWrap);

  const tdLevel = document.createElement('td');
  const badge = document.createElement('span');
  badge.className = `badge badge-${cls}`;
  badge.textContent = entry.level || 'INFO';
  tdLevel.appendChild(badge);

  const tdLogger = document.createElement('td');
  tdLogger.className = 'cell-logger';
  if (entry.sourceFile && state.selectedFile === '__ALL__') {
    tdLogger.classList.add('cell-logger-wrap');
    const sourceBadge = document.createElement('span');
    sourceBadge.className = 'source-file-pill';
    sourceBadge.textContent = entry.sourceFile;
    sourceBadge.title = entry.sourceFile;
    tdLogger.appendChild(sourceBadge);
  }
  const loggerSpan = document.createElement('span');
  loggerSpan.textContent = entry.logger || (entry.raw ? '(raw)' : '');
  tdLogger.appendChild(loggerSpan);
  tdLogger.title = [entry.sourceFile, entry.logger].filter(Boolean).join(' • ');

  const tdMessage = document.createElement('td');
  tdMessage.className = 'cell-message';
  const msgSpan = document.createElement('span');
  msgSpan.textContent = entry.message || '';
  tdMessage.appendChild(msgSpan);

  if (entry.stackTrace) {
    const stackLines = entry.stackTrace.split('\n').length;
    const pill = document.createElement('span');
    pill.className = 'stack-pill';
    pill.textContent = `+${stackLines} trace lines`;
    tdMessage.appendChild(pill);
  }

  tr.appendChild(tdTime);
  tr.appendChild(tdLevel);
  tr.appendChild(tdLogger);
  tr.appendChild(tdMessage);

  tr.addEventListener('click', () => openDetailModal(entry));
  return tr;
}

function renderEntries() {
  renderSummaryPanel();

  if (state.entries.length === 0) {
    renderEmptyTable('No log entries match the current filters.');
    statusCount.textContent = '0 entries shown';
    return;
  }

  // state.entries is stored newest-first (index 0 = latest, last index = oldest loaded)
  const newestEntry = state.entries[0];
  const oldestEntry = state.entries[state.entries.length - 1];
  const displayList = state.sortOrder === 'asc' ? state.entries.slice().reverse() : state.entries;

  const startIdx = (state.page - 1) * state.pageSize + 1;
  const endIdx = startIdx + state.entries.length - 1;

  logTbody.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (const entry of displayList) {
    let tag = '';
    if (state.page === 1 && entry === newestEntry) tag = 'latest';
    else if (!state.hasMore && entry === oldestEntry) tag = 'oldest';
    frag.appendChild(createLogRowElement(entry, tag));
  }
  logTbody.appendChild(frag);

  const latestTime = newestEntry?.time || '—';
  const oldestTime = oldestEntry?.time || '—';
  const orderLabel = state.sortOrder === 'desc' ? 'Latest → Oldest' : 'Oldest → Latest';
  setMetaChips(statusCount, [
    { label: `Page ${state.page}`, value: `(${startIdx}–${endIdx}${state.hasMore ? '+' : ''})` },
    { value: orderLabel },
    { label: 'Latest:', value: latestTime },
    { label: 'Oldest:', value: oldestTime },
  ]);

  renderPagination(startIdx, endIdx);
}

function renderPagination(startIdx, endIdx) {
  pagingBar.classList.remove('hidden');
  const exactTotal = getExactTotalForActiveLevel();
  const totalPages =
    exactTotal !== null ? Math.max(1, Math.ceil(exactTotal / state.pageSize)) : null;

  if (exactTotal !== null) {
    pagingInfo.textContent = `Showing ${startIdx.toLocaleString()}–${endIdx.toLocaleString()} of ${exactTotal.toLocaleString()} • Page ${state.page} of ${totalPages.toLocaleString()}`;
  } else {
    pagingInfo.textContent = `Showing ${startIdx}–${endIdx}${state.hasMore ? ' (more older available)' : ' (end of results)'} • Page ${state.page}`;
  }

  btnPageFirst.disabled = state.loading || state.page <= 1;
  btnPagePrev.disabled = state.loading || state.page <= 1;
  btnPageNext.disabled = state.loading || !state.hasMore;

  pageNumbers.innerHTML = '';
  const maxShownPage =
    totalPages !== null ? totalPages : state.hasMore ? state.page + 1 : state.page;
  const startPage = Math.max(1, state.page - 2);
  const endPage = Math.min(maxShownPage, startPage + 4);
  const adjustedStart = Math.max(1, endPage - 4);

  if (adjustedStart > 1) {
    pageNumbers.appendChild(createPageButton(1));
    if (adjustedStart > 2) {
      const dots = document.createElement('span');
      dots.className = 'page-ellipsis';
      dots.textContent = '…';
      pageNumbers.appendChild(dots);
    }
  }

  for (let p = adjustedStart; p <= endPage; p++) {
    pageNumbers.appendChild(createPageButton(p));
  }

  if (state.hasMore && endPage < maxShownPage) {
    const dots = document.createElement('span');
    dots.className = 'page-ellipsis';
    dots.textContent = '…';
    pageNumbers.appendChild(dots);
  }
}

function createPageButton(pageNum) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `page-btn${pageNum === state.page ? ' active' : ''}`;
  btn.textContent = String(pageNum);
  btn.disabled = state.loading || pageNum === state.page;
  btn.setAttribute('aria-current', pageNum === state.page ? 'page' : 'false');
  btn.addEventListener('click', () => goToPage(pageNum));
  return btn;
}

function goToPage(targetPage) {
  const nextPage = Math.max(1, Number(targetPage) || 1);
  if (state.loading || nextPage === state.page) return;
  loadEntries(nextPage);
}

function explainLogEntry(entry) {
  const cls = levelClass(entry.level);
  const rawMsg = (entry.message || '').trim();
  const stack = (entry.stackTrace || '').trim();
  const extraText = entry.extra ? JSON.stringify(entry.extra) : '';
  const combined = `${rawMsg}\n${stack}\n${extraText}`;

  if (cls !== 'error' && cls !== 'warn' && !stack) {
    return null;
  }

  let explanation = '';
  if (/sqlstate\[42s22\]|unknown column|column not found/i.test(combined)) {
    explanation =
      'Database schema mismatch: a SQL query referenced a table column that does not exist (missing migration or outdated column name).';
  } else if (/sqlstate\[23000\]|duplicate entry|integrity constraint/i.test(combined)) {
    explanation =
      'Database integrity conflict: an insert or update violated a unique key or foreign-key constraint.';
  } else if (/call to a member function .* on null/i.test(combined)) {
    explanation =
      'PHP null object error: the code tried to call a method on a variable or object that was null at runtime.';
  } else if (/undefined variable|undefined array key|undefined index/i.test(combined)) {
    explanation =
      'Missing PHP variable or array key: a template or controller accessed a variable/key that was not initialized before use.';
  } else if (/headers already sent/i.test(combined)) {
    explanation =
      'PHP header warning: output was written to the response before HTTP headers or redirects were sent.';
  } else if (/maximum execution time/i.test(combined)) {
    explanation =
      'Script timeout: a request or CLI task exceeded the maximum PHP execution time limit.';
  } else if (/notfoundexception|page not found|\b404\b/i.test(combined)) {
    explanation =
      'Resource not found (404): a requested route, image, or file path does not exist on the server.';
  } else if (/unknown_face|face_mismatch/i.test(combined)) {
    explanation =
      'Face recognition check rejected the punch because the detected face did not match an enrolled employee or fell below the confidence threshold.';
  } else if (/no_active_punch_in|duplicate_punch|cooldown_active|shift_completed/i.test(combined)) {
    explanation =
      'Attendance validation rule blocked the punch (e.g. duplicate punch, cooldown active, missing punch-in, or shift already completed).';
  } else if (/communications link failure|connection refused|econnrefused|unable to acquire jdbc connection/i.test(combined)) {
    explanation =
      'The application could not establish a network or database connection. Check whether the database/target service is running, reachable on its configured port, or blocked by a firewall.';
  } else if (/timed?\s*out|sockettimeout|connecttimeout|etimedout/i.test(combined)) {
    explanation =
      'An operation waited too long for a response from a database, API, or downstream server and timed out.';
  } else if (/access denied|unauthorized|forbidden|authentication failed|invalid token|401|403/i.test(combined)) {
    explanation =
      'Authentication or authorization was rejected. Verify the configured username/password, API token, or service permissions.';
  } else if (/nullpointerexception|nullreferenceexception|cannot read properties of null|cannot read property/i.test(combined)) {
    explanation =
      'The application tried to use an object or field that was missing/null at runtime.';
  } else if (/outofmemoryerror|java heap space|gc overhead limit/i.test(combined)) {
    explanation =
      'The application ran out of allocated memory while handling a request or batch job.';
  } else if (/filenotfoundexception|nosuchfileexception|enoent|cannot find the path/i.test(combined)) {
    explanation =
      'A required file or directory path does not exist or cannot be accessed on the server.';
  } else if (/sqlexception|sql error|hibernate|deadlock|constraintviolation/i.test(combined)) {
    explanation =
      'A database query, connection pool, or transaction failed inside the persistence layer.';
  } else if (cls === 'error') {
    explanation =
      'An application error occurred at this point in execution. Review the message and stack trace details below for the failing operation.';
  } else if (cls === 'warn') {
    explanation =
      'The application logged a warning condition that did not stop execution immediately but may indicate degraded health or a follow-up failure.';
  } else {
    explanation = 'Stack trace or diagnostic details are attached to this entry.';
  }

  const headline = extractExceptionHeadline(stack);
  const lines = stack ? stack.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
  const causedByLine = lines.find((l) => /^Caused by:/i.test(l)) || '';
  const firstFrame =
    lines.find((l) => /^at\s+\S+\.(?:evams|tssil|acme|app|com|org)\S*/i.test(l)) ||
    lines.find((l) => /^at\s+/i.test(l)) ||
    lines.find((l) => /^#\d+\s+/.test(l)) ||
    '';

  return {
    cls,
    title: cls === 'warn' ? 'Warning Summary' : 'What Happened',
    explanation,
    causeText: entry.extra?.exception || causedByLine || headline || '',
    whereText: entry.extra?.location || firstFrame || '',
  };
}

function openDetailModal(entry) {
  state.currentDetailEntry = entry;
  const cls = levelClass(entry.level);
  detailLevelBadge.className = `badge badge-${cls}`;
  detailLevelBadge.textContent = entry.level || 'INFO';
  detailTime.textContent = entry.time || '—';
  detailThread.textContent = entry.thread || '—';
  detailLogger.textContent = entry.logger || '—';
  const lineLabel = entry.raw ? 'Unparsed raw line' : `Line ${entry.lineNumber || '—'}`;
  detailLine.textContent = entry.sourceFile ? `${entry.sourceFile} • ${lineLabel}` : lineLabel;
  detailMessage.textContent = entry.message || '';

  const insight = explainLogEntry(entry);
  if (insight) {
    detailInsight.className = `insight-card insight-${insight.cls}`;
    detailInsightTitle.textContent = insight.title;
    detailInsightSummary.textContent = insight.explanation;
    if (insight.causeText) {
      detailInsightCause.textContent = `Root Cause: ${insight.causeText}`;
      detailInsightCause.classList.remove('hidden');
    } else {
      detailInsightCause.textContent = '';
      detailInsightCause.classList.add('hidden');
    }
    if (insight.whereText) {
      detailInsightWhere.textContent = `Code Location: ${insight.whereText}`;
      detailInsightWhere.classList.remove('hidden');
    } else {
      detailInsightWhere.textContent = '';
      detailInsightWhere.classList.add('hidden');
    }
  } else {
    detailInsight.className = 'insight-card hidden';
    detailInsightSummary.textContent = '';
    detailInsightCause.classList.add('hidden');
    detailInsightWhere.classList.add('hidden');
  }
  detailAiResult.classList.add('hidden');
  detailAiResult.innerHTML = '';
  btnAiExplain.disabled = false;
  btnAiExplain.textContent = 'Analyze with Open-Source AI';

  if (entry.stackTrace) {
    detailStack.textContent = entry.stackTrace;
    detailStackSection.classList.remove('hidden');
  } else {
    detailStack.textContent = '';
    detailStackSection.classList.add('hidden');
  }

  if (entry.extra && Object.keys(entry.extra).length > 0) {
    detailExtra.textContent = JSON.stringify(entry.extra, null, 2);
    detailExtraSection.classList.remove('hidden');
  } else {
    detailExtra.textContent = '';
    detailExtraSection.classList.add('hidden');
  }

  detailBackdrop.classList.remove('hidden');
}

function closeDetailModal() {
  detailBackdrop.classList.add('hidden');
  state.currentDetailEntry = null;
}

async function loadApps() {
  clearError();
  const appsData = await apiFetch('/api/apps');
  state.apps = appsData.applications || [];

  // Single unified source (no Application dropdown)
  state.selectedAppId = state.apps.length > 0 ? state.apps[0].id : '';
  await loadFiles(state.selectedAppId, false);
}

async function loadFiles(appId, autoSelectFirst = false) {
  clearError();
  state.files = [];
  state.selectedFile = '';
  state.entries = [];
  state.summary = null;
  state.recentErrors = [];
  summaryCacheKey = '';
  exitClustersView();
  summaryPanel.classList.add('hidden');
  statusBar.classList.add('hidden');

  btnConfigSource.disabled = !appId || state.user?.role !== 'admin';
  selectFile.innerHTML = '<option value="">Loading files...</option>';
  selectFile.disabled = true;

  if (!appId) {
    selectFile.innerHTML = '<option value="">Select log file...</option>';
    renderEmptyTable('No log source configured.');
    statusMeta.innerHTML = '';
    statusCount.innerHTML = '';
    return;
  }

  try {
    const data = await apiFetch(`/api/apps/${encodeURIComponent(appId)}/files`);
    state.files = data.files || [];

    if (state.files.length === 0) {
      selectFile.innerHTML = '<option value="">No matching log files found</option>';
      renderEmptyTable('No log files found in the configured folder.');
      statusMeta.innerHTML = '';
      statusCount.innerHTML = '';
      return;
    }

    const now = new Date();
    const todayYmd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    selectFile.innerHTML = '<option value="">Select log file...</option>';
    if (state.files.length > 1) {
      const allOpt = document.createElement('option');
      allOpt.value = '__ALL__';
      allOpt.textContent = `All Files (Merged - Latest Across ${state.files.length} Files)`;
      selectFile.appendChild(allOpt);
    }
    let markedLatest = false;
    for (const file of state.files) {
      const opt = document.createElement('option');
      opt.value = file.name;
      const tags = [];
      if (file.isGzip) {
        tags.push('gz');
      } else if (file.isRotated) {
        tags.push('rotated');
      } else if (!markedLatest) {
        tags.push('latest');
        markedLatest = true;
      } else if (file.fileDate === todayYmd) {
        tags.push('today');
      }
      const tagText = tags.length ? ` [${tags.join(', ')}]` : '';
      const modStr = file.lastModified ? ` • ${new Date(file.lastModified).toLocaleString()}` : '';
      opt.textContent = `${file.name}${tagText} (${formatBytes(file.size)}${modStr})`;
      selectFile.appendChild(opt);
    }

    selectFile.disabled = false;
    if (autoSelectFirst && state.files.length > 0) {
      state.selectedFile = state.files[0].name;
      selectFile.value = state.selectedFile;
      await loadEntries(true);
    } else {
      selectFile.value = '';
      renderEmptyTable('Select a log file from the dropdown to view entries.');
    pagingBar.classList.add('hidden');
      statusMeta.innerHTML = '';
      statusCount.innerHTML = '';
      statusBar.classList.add('hidden');
    }
  } catch (err) {
    selectFile.innerHTML = '<option value="">Agent unavailable</option>';
    showError(err.message);
    renderEmptyTable('Unable to load files from Log Agent.');
    statusMeta.innerHTML = '';
    statusCount.innerHTML = '';
    statusBar.classList.add('hidden');
  }
}

async function loadEntries(targetPage = 1, allowDateFallback = true) {
  if (!state.selectedAppId || !state.selectedFile) return;

  if (entriesAbortController) {
    entriesAbortController.abort();
  }
  entriesAbortController = new AbortController();
  const reqSeq = ++entriesRequestSeq;

  const pageNum = typeof targetPage === 'number' && targetPage >= 1 ? targetPage : 1;
  state.page = pageNum;
  clearError();

  state.loading = true;
  btnPageFirst.disabled = true;
  btnPagePrev.disabled = true;
  btnPageNext.disabled = true;

  try {
    const params = buildFilterQueryParams();
    params.set('page', String(state.page));
    params.set('pageSize', String(state.pageSize));

    const isAllMerged = state.selectedFile === '__ALL__';
    const url = isAllMerged
      ? `/api/apps/${encodeURIComponent(state.selectedAppId)}/entries?${params.toString()}`
      : `/api/apps/${encodeURIComponent(state.selectedAppId)}/files/${encodeURIComponent(state.selectedFile)}/entries?${params.toString()}`;
    const data = await apiFetch(url, { signal: entriesAbortController.signal });
    if (reqSeq !== entriesRequestSeq) return;

    const loadedEntries = data.entries || [];
    const hasDateFilter = Boolean(inputFrom.value || inputTo.value);

    // If user filtered by date while viewing a rolling/dated single file with 0 hits,
    // automatically switch to the matching dated file or All Files (Merged).
    if (
      allowDateFallback &&
      pageNum === 1 &&
      hasDateFilter &&
      !isAllMerged &&
      loadedEntries.length === 0 &&
      state.files.length > 1
    ) {
      const currentFile = state.files.find((f) => f.name === state.selectedFile);
      const fromDate = inputFrom.value;
      const toDate = inputTo.value;
      const sameDay = fromDate && toDate && fromDate === toDate ? fromDate : !toDate ? fromDate : '';
      const match =
        sameDay && currentFile ? findMatchingDatedFile(fileBaseWithoutDate(currentFile), sameDay) : null;
      const fallbackFile = match && match.name !== state.selectedFile ? match.name : '__ALL__';
      state.selectedFile = fallbackFile;
      selectFile.value = fallbackFile;
      state.loading = false;
      return loadEntries(1, false);
    }

    state.entries = loadedEntries;
    state.hasMore = Boolean(data.hasMore);

    const currentKey = getSummaryCacheKey();
    const needsSummaryRefresh = summaryCacheKey !== currentKey;
    if (needsSummaryRefresh) {
      state.summary = {
        allCount: 0,
        allHasMore: false,
        infoCount: 0,
        infoHasMore: false,
        errorCount: 0,
        errorHasMore: false,
        warnCount: 0,
        warnHasMore: false,
        loading: true,
      };
      summaryCacheKey = currentKey;
    }

    const modTime = data.lastModified ? new Date(data.lastModified).toLocaleString() : '—';
    const pathLabel = data.filePath ? data.filePath : data.fileName;
    statusBar.classList.remove('hidden');
    const metaChips = [
      { value: pathLabel, cls: 'meta-chip-path', title: pathLabel },
      { label: 'Size:', value: formatBytes(data.fileSize) },
      { label: 'Updated:', value: modTime },
    ];
    if (isAllMerged && Number.isFinite(data.filesScanned)) {
      metaChips.push({ label: 'Merged:', value: `${data.filesScanned}/${data.totalCandidateFiles} files` });
    }
    setMetaChips(statusMeta, metaChips);
    renderEntries();
    tableContainer.scrollTop = 0;

    if (state.groupSimilar) {
      loadClustersView();
    } else {
      clustersPanel.classList.add('hidden');
      tableContainer.classList.remove('hidden');
    }

    if (needsSummaryRefresh) {
      refreshSummaryCounts(currentKey, loadedEntries);
    }
  } catch (err) {
    if (err?.name === 'AbortError' || reqSeq !== entriesRequestSeq) return;
    showError(err.message);
    state.entries = [];
    state.hasMore = false;
    renderEmptyTable('Failed to load log entries.');
  } finally {
    if (reqSeq === entriesRequestSeq) {
      state.loading = false;
      btnPageFirst.disabled = state.page <= 1;
      btnPagePrev.disabled = state.page <= 1;
      btnPageNext.disabled = !state.hasMore;
    }
  }
}

btnToggleClusters.addEventListener('click', () => {
  if (state.groupSimilar) {
    exitClustersView();
  } else {
    state.groupSimilar = true;
    btnToggleClusters.classList.add('active');
    btnToggleClusters.textContent = 'Show All Rows';
    loadClustersView();
  }
});

btnAiExplain.addEventListener('click', async () => {
  if (!state.currentDetailEntry) return;
  btnAiExplain.disabled = true;
  btnAiExplain.textContent = 'Analyzing locally...';
  detailAiResult.classList.remove('hidden');
  detailAiResult.textContent = 'Querying local open-source LLM...';

  try {
    const res = await apiFetch('/api/ai/explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entry: state.currentDetailEntry }),
    });
    renderAiBox(detailAiResult, {
      badge: `${res.provider} • ${res.model}${res.cached ? ' (cached)' : ''}`,
      summary: res.summary,
      rootCause: res.rootCause,
      items: res.suggestedChecks,
      itemsLabel: 'Suggested Checks',
    });
  } catch (err) {
    detailAiResult.textContent = err.message;
  } finally {
    btnAiExplain.disabled = false;
    btnAiExplain.textContent = 'Analyze with Open-Source AI';
  }
});

btnAiSummarize.addEventListener('click', async () => {
  if (!state.clustersData) return;
  btnAiSummarize.disabled = true;
  btnAiSummarize.textContent = 'Summarizing locally...';
  clustersAiBox.classList.remove('hidden');
  clustersAiBox.textContent = 'Querying local open-source LLM for incident summary...';

  try {
    const res = await apiFetch('/api/ai/summarize-clusters', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state.clustersData),
    });
    renderAiBox(clustersAiBox, {
      badge: `${res.provider} • ${res.model}${res.cached ? ' (cached)' : ''}`,
      summary: res.overview,
      items: res.priorities,
      itemsLabel: 'Priority Next Steps',
    });
  } catch (err) {
    clustersAiBox.textContent = err.message;
  } finally {
    btnAiSummarize.disabled = false;
    btnAiSummarize.textContent = 'AI Incident Summary';
  }
});

function renderAiBox(container, { badge, summary, rootCause, items, itemsLabel }) {
  container.innerHTML = '';
  if (badge) {
    const tag = document.createElement('div');
    tag.className = 'ai-badge';
    tag.textContent = `Open-Source AI (${badge})`;
    container.appendChild(tag);
  }
  if (summary) {
    const p = document.createElement('p');
    p.className = 'ai-summary-text';
    p.textContent = summary;
    container.appendChild(p);
  }
  if (rootCause) {
    const rc = document.createElement('div');
    rc.className = 'insight-detail';
    rc.textContent = `AI Root Cause: ${rootCause}`;
    container.appendChild(rc);
  }
  if (Array.isArray(items) && items.length > 0) {
    const label = document.createElement('div');
    label.className = 'ai-list-label';
    label.textContent = itemsLabel || 'Checks';
    container.appendChild(label);
    const ul = document.createElement('ul');
    ul.className = 'ai-checks-list';
    for (const item of items) {
      const li = document.createElement('li');
      li.textContent = item;
      ul.appendChild(li);
    }
    container.appendChild(ul);
  }
}

btnToggleErrors.addEventListener('click', () => {
  state.showErrorHighlights = !state.showErrorHighlights;
  renderSummaryPanel();
});

async function openConfigModal() {
  if (!state.selectedAppId) return;
  configError.classList.add('hidden');
  configForm.reset();
  try {
    const cfg = await apiFetch(`/api/apps/${encodeURIComponent(state.selectedAppId)}/config`);
    initialCfgState = cfg;
    cfgAppName.value = cfg.name || cfg.id;
    cfgAgentUrl.value = cfg.agentUrl || '';
    cfgAgentAppId.value = cfg.agentAppId || '';
    cfgLogDir.value = cfg.logDir || '';
    cfgFilePattern.value = cfg.filePattern || '*.log*';
    cfgApiToken.value = '';

    const fmt = cfg.format || { type: 'auto' };
    if (fmt.type === 'auto') cfgFormatSelect.value = 'auto';
    else if (fmt.type === 'json') cfgFormatSelect.value = 'json';
    else if (fmt.type === 'logfmt') cfgFormatSelect.value = 'logfmt';
    else if (fmt.type === 'access') cfgFormatSelect.value = 'access';
    else if (fmt.type === 'preset' && fmt.preset) cfgFormatSelect.value = fmt.preset;
    else if (fmt.type === 'regex' && fmt.pattern) {
      cfgFormatSelect.value = 'custom';
      cfgCustomPattern.value = fmt.pattern;
    } else {
      cfgFormatSelect.value = 'auto';
    }
    cfgCustomWrap.classList.toggle('hidden', cfgFormatSelect.value !== 'custom');

    cfgLogDir.disabled = !cfg.canEditLogDir;
    cfgFilePattern.disabled = !cfg.canEditLogDir;
    cfgFormatSelect.disabled = !cfg.canEditLogDir;
    if (!cfg.canEditLogDir) {
      cfgLogDirHint.textContent =
        'Remote server path is managed on that server\'s agent config; change Server / Agent URL above to connect to another server.';
      cfgLogDirHint.classList.remove('hidden');
    } else {
      cfgLogDirHint.classList.add('hidden');
    }
    configBackdrop.classList.remove('hidden');
  } catch (err) {
    showError(err.message);
  }
}

function closeConfigModal() {
  configBackdrop.classList.add('hidden');
  initialCfgState = null;
}

cfgFormatSelect.addEventListener('change', () => {
  cfgCustomWrap.classList.toggle('hidden', cfgFormatSelect.value !== 'custom');
});

function serializeSelectedFormat() {
  const sel = cfgFormatSelect.value;
  if (sel === 'auto') return { type: 'auto' };
  if (sel === 'json') return { type: 'json' };
  if (sel === 'logfmt') return { type: 'logfmt' };
  if (sel === 'access') return { type: 'access' };
  if (sel === 'custom') return { type: 'regex', pattern: cfgCustomPattern.value.trim() };
  return { type: 'preset', preset: sel };
}

btnConfigSource.addEventListener('click', openConfigModal);
btnCloseConfig.addEventListener('click', closeConfigModal);
btnCancelConfig.addEventListener('click', closeConfigModal);
configBackdrop.addEventListener('click', (e) => {
  if (e.target === configBackdrop) closeConfigModal();
});

configForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.selectedAppId) return;
  configError.classList.add('hidden');
  btnSubmitConfig.disabled = true;
  btnSubmitConfig.textContent = 'Connecting...';

  try {
    const payload = {
      agentUrl: cfgAgentUrl.value.trim(),
      agentAppId: cfgAgentAppId.value.trim(),
    };
    if (cfgApiToken.value.trim()) {
      payload.apiToken = cfgApiToken.value.trim();
    }
    if (initialCfgState?.canEditLogDir) {
      const nextDir = cfgLogDir.value.trim();
      const nextPat = cfgFilePattern.value.trim();
      if (nextDir && nextDir !== (initialCfgState.logDir || '')) {
        payload.logDir = nextDir;
      }
      if (nextPat && nextPat !== (initialCfgState.filePattern || '')) {
        payload.filePattern = nextPat;
      }
      const nextFormat = serializeSelectedFormat();
      if (JSON.stringify(nextFormat) !== JSON.stringify(initialCfgState.format || {})) {
        payload.format = nextFormat;
      }
    }

    await apiFetch(`/api/apps/${encodeURIComponent(state.selectedAppId)}/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    closeConfigModal();
    state.showErrorHighlights = false;
    await loadFiles(state.selectedAppId, true);
  } catch (err) {
    configError.textContent = err.message;
    configError.classList.remove('hidden');
  } finally {
    btnSubmitConfig.disabled = false;
    btnSubmitConfig.textContent = 'Save & Fetch Logs';
  }
});

// Event Listeners
loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  loginError.classList.add('hidden');
  try {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: loginUsername.value.trim(),
        password: loginPassword.value,
      }),
    });
    showAppScreen(data.user);
    await loadApps();
  } catch (err) {
    loginError.textContent = err.message;
    loginError.classList.remove('hidden');
  }
});

btnLogout.addEventListener('click', async () => {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  showLoginScreen();
});

selectFile.addEventListener('change', () => {
  state.selectedFile = selectFile.value;
  if (!state.selectedFile) {
    state.entries = [];
    state.summary = null;
    state.recentErrors = [];
    summaryCacheKey = '';
    exitClustersView();
    summaryPanel.classList.add('hidden');
    statusBar.classList.add('hidden');
    renderEmptyTable('Select a log file from the dropdown to view entries.');
    pagingBar.classList.add('hidden');
    statusMeta.innerHTML = '';
    statusCount.innerHTML = '';
    return;
  }
  loadEntries(true);
});

function applyFiltersAndLoad() {
  if (!syncFileToDateRange()) return;
  loadEntries(1);
}

btnSearch.addEventListener('click', applyFiltersAndLoad);

inputFrom.addEventListener('change', () => {
  if (!inputFrom.value) {
    if (inputFromTime) inputFromTime.value = '';
    if (autoSyncToDate) {
      inputTo.value = '';
      if (inputToTime) inputToTime.value = '';
      autoSyncToDate = false;
    }
    if (!state.selectedFile) return;
  } else if (!inputTo.value || autoSyncToDate || inputTo.value < inputFrom.value) {
    inputTo.value = inputFrom.value;
    autoSyncToDate = true;
  }
  applyFiltersAndLoad();
});

inputFromTime?.addEventListener('change', () => {
  if (inputFromTime.value && !inputFrom.value) {
    inputFrom.value = getLocalTodayYmd();
    if (!inputTo.value) {
      inputTo.value = inputFrom.value;
      autoSyncToDate = true;
    }
  }
  if (inputFrom.value) applyFiltersAndLoad();
});

inputTo.addEventListener('change', () => {
  autoSyncToDate = false;
  if (!inputTo.value) {
    if (inputToTime) inputToTime.value = '';
    if (!state.selectedFile) return;
  } else if (inputFrom.value && inputTo.value < inputFrom.value) {
    inputFrom.value = inputTo.value;
  }
  applyFiltersAndLoad();
});

inputToTime?.addEventListener('change', () => {
  autoSyncToDate = false;
  if (inputToTime.value && !inputTo.value) {
    inputTo.value = inputFrom.value || getLocalTodayYmd();
  }
  if (inputTo.value) applyFiltersAndLoad();
});

for (const chip of levelChips) {
  chip.addEventListener('click', () => {
    setLevelFilter(chip.dataset.level || 'ALL');
    applyFiltersAndLoad();
  });
}

btnSortOrder.addEventListener('click', () => {
  state.sortOrder = state.sortOrder === 'desc' ? 'asc' : 'desc';
  btnSortOrder.textContent = state.sortOrder === 'desc' ? 'Order: Latest First' : 'Order: Oldest First';
  if (state.entries.length > 0) {
    renderEntries();
  }
});

btnClearFilters.addEventListener('click', () => {
  setLevelFilter('ALL');
  inputFrom.value = '';
  if (inputFromTime) inputFromTime.value = '';
  inputTo.value = '';
  if (inputToTime) inputToTime.value = '';
  autoSyncToDate = false;
  if (state.selectedFile) {
    loadEntries(1);
  }
});

btnPageFirst.addEventListener('click', () => goToPage(1));
btnPagePrev.addEventListener('click', () => {
  if (state.page > 1) goToPage(state.page - 1);
});
btnPageNext.addEventListener('click', () => {
  if (state.hasMore) goToPage(state.page + 1);
});
selectPageSize.addEventListener('change', () => {
  const nextSize = Number(selectPageSize.value) || 50;
  state.pageSize = nextSize;
  if (state.selectedFile) {
    loadEntries(1);
  }
});

btnCloseDetail.addEventListener('click', closeDetailModal);
detailBackdrop.addEventListener('click', (e) => {
  if (e.target === detailBackdrop) closeDetailModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!detailBackdrop.classList.contains('hidden')) closeDetailModal();
    if (!configBackdrop.classList.contains('hidden')) closeConfigModal();
    if (!techInfoPopover.classList.contains('hidden')) {
      techInfoPopover.classList.add('hidden');
      btnTechInfo.setAttribute('aria-expanded', 'false');
    }
  }
});

btnCopyMessage.addEventListener('click', async () => {
  if (!state.currentDetailEntry) return;
  await navigator.clipboard?.writeText(state.currentDetailEntry.message || '');
  btnCopyMessage.textContent = 'Copied';
  setTimeout(() => { btnCopyMessage.textContent = 'Copy'; }, 1200);
});

btnCopyStack.addEventListener('click', async () => {
  if (!state.currentDetailEntry) return;
  await navigator.clipboard?.writeText(state.currentDetailEntry.stackTrace || '');
  btnCopyStack.textContent = 'Copied';
  setTimeout(() => { btnCopyStack.textContent = 'Copy'; }, 1200);
});

// Bootstrapping
renderTechInfoBadges();
async function init() {
  try {
    const data = await apiFetch('/api/auth/me');
    showAppScreen(data.user);
    await loadApps();
  } catch {
    showLoginScreen();
  }
}

init();
