const API_RESULTS = '/.netlify/functions/fetch-results';
const API_QUESTIONS = '/.netlify/functions/fetch-questions';
const API_MANAGE_Q = '/.netlify/functions/manage-questions';
const API_DEL_RESULT = '/.netlify/functions/delete-result';
const API_FETCH_WAITING = '/.netlify/functions/fetch-waiting-questions';
const API_MANAGE_WAITING = '/.netlify/functions/manage-waiting-questions';
const API_MANAGE_STUDENTS = '/.netlify/functions/manage-students';
const API_ASSIGNED_TESTS = '/.netlify/functions/manage-assigned-tests';
const API_PRESET_TESTS = '/.netlify/functions/manage-preset-tests';

// Token-ul este gestionat acum 100% de browser (HttpOnly cookie)
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.has('token')) {
    const cleanUrl = window.location.pathname + window.location.hash;
    window.history.replaceState({}, document.title, cleanUrl);
}

function normalizeSearchText(str) {
    if (!str) return '';
    return str.toString()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[șş]/g, 's')
        .replace(/[țţ]/g, 't')
        .trim();
}



function renderMath(element) {
    if (!element) return;
    if (!window.renderMathInElement) {
        setTimeout(() => renderMath(element), 60);
        setTimeout(() => renderMath(element), 250);
        return;
    }
    try {
        window.renderMathInElement(element, {
            delimiters: [
                { left: '$$', right: '$$', display: true },
                { left: '$', right: '$', display: false },
                { left: '\\(', right: '\\)', display: false },
                { left: '\\[', right: '\\]', display: true }
            ],
            output: 'html',
            throwOnError: false,
            ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'annotation'],
            ignoredClasses: ['katex', 'no-math']
        });
    } catch (e) {
        console.warn('KaTeX error:', e);
    }
}
window.renderMath = renderMath;

let isAdminSessionRedirecting = false;

const fetchWithToken = async (url, options = {}) => {
    try {
        const fetchOptions = {
            credentials: 'same-origin',
            ...options,
            headers: {
                ...(options.headers || {})
            }
        };
        const res = await fetch(url, fetchOptions);
        if (res.status === 401 || res.status === 403) {
            if (!isAdminSessionRedirecting) {
                isAdminSessionRedirecting = true;
                showToast('Sesiune expirată sau neautorizată.', true);
                setTimeout(() => { window.location.href = '/admin-login.html'; }, 1500);
            }
        }
        return res;
    } catch (e) {
        throw e;
    }
};

let resultsData = [];
let questionsData = [];
let waitingQuestionsData = [];
let currentWaitingEditId = null;
let studentsData = [];

const API_MANAGE_LEADS = '/.netlify/functions/manage-leads';

// Shared cross-module admin UI state
let currentSelectedResult = null;
let currentDetailsFilter = 'all';
let cachedQuestionCounts = null;
let cmEditor = null;
let currentQuestionImages = []; // Array of { type: 'url'|'file', url: string, file?: File, previewUrl?: string }
let assignedTestsData = [];
let currentSituatieFilter = 'all'; // 'all' | 'attention' | 'normal'
let manuallySelectedQuestions = new Set();
let isSelectingForPreset = false;
const studentQuestionStatusCache = new Map();
const studentAssignedSetCache = new Map();
let manualQuestionsRenderLimit = 60;
let currentAssignMode = 'dynamic'; // 'dynamic' | 'preset'
let presetTestsData = [];
let presetSelectedQuestions = new Set();
let isReplacingForPreset = false;
let currentDraftTest = null;
let currentlyPreviewedTestId = null;
let isPreviewingDraft = false;
let currentAssignedFilter = 'all';
let currentlyPreviewedTestObj = null;
let currentlyPreviewedTestQuestions = [];
let replacingQuestionId = null;
let replacingDraftId = null;
let manualReplaceRenderLimit = 60;
let allLeads = [];
let bulkAssignSelectedStudents = new Set();
let currentBulkAssignPreset = null;

const subcategoriesMap = {
    "Fundamente": ["Operatori si expresii", "Structuri de control", "Complexitati", "Pseudocod"],
    "Organizarea Datelor": ["Vectori", "Matrice", "Siruri de caractere", "Structuri de date (struct)"],
    "Subprograme": ["Transmitere prin valoare", "Transmitere prin referinta", "Recursivitate"],
    "Backtracking": ["Teorie si aplicare practica"],
    "Grafuri si Arbori": ["Grafuri orientate", "Grafuri neorientate", "Arbori"]
};

let currentExamTab = 'Toate'; // Default to all questions
window.setExamTab = function (type) {
    currentExamTab = type || 'Toate';
    const titleLabel = currentExamTab === 'Toate' ? 'Toate Categoriile' : currentExamTab;
    const titleEl = document.getElementById('tab-intrebari-title');
    if (titleEl) {
        titleEl.innerHTML = `<span class="gradient-text">Bază de Întrebări - ${escapeHtml(titleLabel)}</span>`;
    }

    // Sync pill buttons
    document.querySelectorAll('.exam-pill').forEach(p => {
        p.classList.toggle('active', p.dataset.exam === currentExamTab);
    });

    // Ensure tab-intrebari is active in main tabs
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.getElementById('btn-tab-intrebari')?.classList.add('active');
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    document.getElementById('tab-intrebari')?.classList.add('active');

    if (!questionsData || questionsData.length === 0) {
        loadQuestions();
    } else {
        renderQuestions();
    }
};

/* ==================== UTILS ==================== */
function debounce(fn, wait = 180) {
    let timer;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), wait);
    };
}
window.debounce = debounce;

const escapeHtml = (text) => {
    if (text === null || text === undefined) return '';
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};
const formatCodeText = (code) => {
    if (!code) return '';
    return window.AcaDeRenderer ? window.AcaDeRenderer.normalizeCodeText(code) : String(code);
};
const formatQuestionText = (text) => {
    if (!text) return '';
    return window.AcaDeRenderer ? window.AcaDeRenderer.normalizeDisplayText(text) : String(text);
};
const formatTime = (ms) => { const sec = Math.floor(ms / 1000); return `${Math.floor(sec / 60)}:${(sec % 60).toString().padStart(2, '0')}`; };
const formatDate = (iso) => new Date(iso).toLocaleString('ro-RO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function formatEuropeanDateTime(isoString) {
    if (!isoString) return '-';
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return '-';
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    const hours = String(d.getHours()).padStart(2, '0');
    const mins = String(d.getMinutes()).padStart(2, '0');
    return `${day}/${month}/${year} la ora ${hours}:${mins}`;
}
window.formatEuropeanDateTime = formatEuropeanDateTime;

const MONTH_NAMES_RO = [
    '01 - Ianuarie', '02 - Februarie', '03 - Martie', '04 - Aprilie',
    '05 - Mai', '06 - Iunie', '07 - Iulie', '08 - August',
    '09 - Septembrie', '10 - Octombrie', '11 - Noiembrie', '12 - Decembrie'
];

function initDateTimeSelects(prefix) {
    const dayEl = document.getElementById(`${prefix}-day`);
    const monthEl = document.getElementById(`${prefix}-month`);
    const yearEl = document.getElementById(`${prefix}-year`);
    const hourEl = document.getElementById(`${prefix}-hour`);

    if (dayEl && dayEl.options.length === 0) {
        for (let d = 1; d <= 31; d++) {
            const val = String(d).padStart(2, '0');
            dayEl.add(new Option(val, val));
        }
    }
    if (monthEl && monthEl.options.length === 0) {
        MONTH_NAMES_RO.forEach((mName, idx) => {
            const val = String(idx + 1).padStart(2, '0');
            monthEl.add(new Option(mName, val));
        });
    }
    if (yearEl && yearEl.options.length === 0) {
        const currentYear = new Date().getFullYear();
        for (let y = currentYear; y <= currentYear + 3; y++) {
            yearEl.add(new Option(String(y), String(y)));
        }
    }
    if (hourEl && hourEl.options.length === 0) {
        for (let h = 0; h < 24; h++) {
            const val = String(h).padStart(2, '0');
            hourEl.add(new Option(`${val}:00`, val));
        }
    }
}

function setDateTimeSelects(prefix, targetDate) {
    initDateTimeSelects(prefix);
    const d = targetDate instanceof Date ? targetDate : new Date(targetDate);
    if (isNaN(d.getTime())) return;

    const dayEl = document.getElementById(`${prefix}-day`);
    const monthEl = document.getElementById(`${prefix}-month`);
    const yearEl = document.getElementById(`${prefix}-year`);
    const hourEl = document.getElementById(`${prefix}-hour`);

    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = String(d.getFullYear());
    const hh = String(d.getHours()).padStart(2, '0');

    if (dayEl) dayEl.value = dd;
    if (monthEl) monthEl.value = mm;
    if (yearEl) yearEl.value = yyyy;
    if (hourEl) hourEl.value = hh;
}

function getDateTimeFromSelects(prefix) {
    const dayEl = document.getElementById(`${prefix}-day`);
    const monthEl = document.getElementById(`${prefix}-month`);
    const yearEl = document.getElementById(`${prefix}-year`);
    const hourEl = document.getElementById(`${prefix}-hour`);

    if (!dayEl || !monthEl || !yearEl || !hourEl) return null;

    const day = parseInt(dayEl.value);
    const month = parseInt(monthEl.value) - 1;
    const year = parseInt(yearEl.value);
    const hour = parseInt(hourEl.value);

    const dt = new Date(year, month, day, hour, 0, 0, 0);
    return dt.toISOString();
}

function setAssignQuickDate(daysFromNow, hour = 20) {
    const d = new Date();
    d.setDate(d.getDate() + daysFromNow);
    d.setHours(hour, 0, 0, 0);
    setDateTimeSelects('assign', d);
    updateAssignDeadlinePreview();
}
window.setAssignQuickDate = setAssignQuickDate;

function setEditDeadlineQuickDate(daysFromNow, hour = 20) {
    const d = new Date();
    d.setDate(d.getDate() + daysFromNow);
    d.setHours(hour, 0, 0, 0);
    setDateTimeSelects('edit-deadline', d);
    updateEditDeadlinePreview();
}
window.setEditDeadlineQuickDate = setEditDeadlineQuickDate;

function updateAssignDeadlinePreview() {
    const iso = getDateTimeFromSelects('assign');
    const preview = document.getElementById('assign-deadline-preview');
    if (!preview) return;
    if (iso) {
        preview.textContent = `📅 Termen: ${formatEuropeanDateTime(iso)} (Format 24h)`;
    } else {
        preview.textContent = '📅 Termen: Selectează data și ora';
    }
}
window.updateAssignDeadlinePreview = updateAssignDeadlinePreview;

function updateEditDeadlinePreview() {
    const iso = getDateTimeFromSelects('edit-deadline');
    const preview = document.getElementById('edit-deadline-preview');
    if (!preview) return;
    if (iso) {
        preview.textContent = `📅 Termen: ${formatEuropeanDateTime(iso)} (Format 24h)`;
    } else {
        preview.textContent = '📅 Termen: Selectează data și ora';
    }
}
window.updateEditDeadlinePreview = updateEditDeadlinePreview;

function showToast(msg, isError = false) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.className = `toast show ${isError ? 'error' : ''}`;
    setTimeout(() => t.className = 'toast', 2500);
}

/* ==================== TABS ==================== */
document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(btn.dataset.target)?.classList.add('active');

        if (btn.dataset.target === 'tab-rezultate') {
            closeSituatieDetail();
            if (!studentsData || studentsData.length === 0) {
                loadSituatie();
            } else {
                renderSituatieGrid();
            }
        }
        if (btn.dataset.target === 'tab-intrebari') {
            if (!questionsData || questionsData.length === 0) {
                loadQuestions();
            } else {
                renderQuestions();
            }
        }
        if (btn.dataset.target === 'tab-waiting') loadWaitingQuestions();
        if (btn.dataset.target === 'tab-elevi' && studentsData.length === 0) loadStudents();
        if (btn.dataset.target === 'tab-leads') loadLeads();
        if (btn.dataset.target === 'tab-presets') loadPresetTests();
    });
});

