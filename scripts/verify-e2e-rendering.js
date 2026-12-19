#!/usr/bin/env node
/**
 * AcaDE-QUIZ Phase 5 E2E Visual & Functional Verification Script
 * --------------------------------------------------------------
 * 1. Fetches the 5 screenshot questions (220, 169, 93, 1806, 592) read-only from Supabase.
 * 2. Starts an ephemeral local HTTP server serving public/ and mocking /.netlify/functions/*.
 * 3. Drives headless Chromium across Student SPA (Desktop + Mobile + History) and Admin Panel
 *    (modular scripts, lazy-rendering, Result Details modal with KaTeX + Prism).
 */
const fs = require('fs');
const http = require('http');
const path = require('path');

const TARGET_IDS = [220, 169, 93, 1806, 378];
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const SCREENSHOT_DIR = path.join(ROOT_DIR, 'scratch', 'e2e_screenshots');

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.ttf': 'font/ttf',
};

function loadEnv() {
    const env = { ...process.env };
    const envPath = path.join(ROOT_DIR, '.env');
    if (fs.existsSync(envPath)) {
        for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
            const trimmed = line.trim();
            if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
                const idx = trimmed.indexOf('=');
                const k = trimmed.slice(0, idx).trim();
                const v = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
                if (!(k in env)) env[k] = v;
            }
        }
    }
    return env;
}

async function fetchTargetQuestionsFromSupabase(env) {
    const base = env.SUPABASE_URL;
    const key = env.SUPABASE_SERVICE_KEY || env.SUPABASE_KEY;
    if (!base || !key) {
        throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_KEY in .env / environment.');
    }
    const url = `${base}/rest/v1/questions?id=in.(${TARGET_IDS.join(',')})&select=*`;
    const res = await fetch(url, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!res.ok) {
        throw new Error(`Supabase fetch failed: HTTP ${res.status}`);
    }
    const rows = await res.json();
    const byId = new Map(rows.map(r => [Number(r.id), r]));
    return TARGET_IDS.map(id => {
        const q = byId.get(id);
        if (!q) throw new Error(`Question #${id} not found in Supabase`);
        let opts = q.options_json;
        if (typeof opts === 'string') {
            try { opts = JSON.parse(opts); } catch (e) { opts = []; }
        }
        return {
            id: q.id,
            category: q.category,
            subcategory: q.subcategory,
            difficulty: q.difficulty,
            type: q.type,
            exam_type: q.exam_type,
            text: q.text,
            code: q.code || null,
            options: Array.isArray(opts) ? opts : [],
            options_json: Array.isArray(opts) ? opts : [],
            correct_index: q.correct_index,
            image_url: q.image_url || null,
            hint: q.hint || 'Matricea are $n \\times n$ elemente și proprietatea $a_{i,j} = a_{j,i}$.',
        };
    });
}

function buildMockServer(liveQuestions) {
    const adminQuestions = liveQuestions.map(q => ({ ...q }));
    const mockDetails = liveQuestions.map((q, idx) => ({
        number: idx + 1,
        id: q.id,
        type: q.type,
        category: q.category,
        subcategory: q.subcategory,
        exam_type: q.exam_type,
        difficulty: q.difficulty,
        text: q.text,
        code: q.code,
        image_url: q.image_url,
        options: q.options,
        studentAnswer: (q.correct_index + 1) % q.options.length,
        correctAnswer: q.correct_index,
        isCorrect: false,
        hint: q.hint,
    }));

    const mockResultSummary = {
        id: 9001,
        student_name: 'elev.e2e',
        student_username: 'elev.e2e',
        score: 40,
        total_points: 100,
        time_taken_ms: 185000,
        blur_count: 0,
        test_type: 'intermediar:Poli',
        created_at: new Date().toISOString(),
        student_email: null,
        is_discussed: false,
        category_stats: {
            'Organizarea Datelor': { seen: 4, correct: 1 },
            'Grafuri si Arbori': { seen: 1, correct: 0 },
        },
    };
    const mockResultFull = { ...mockResultSummary, details_json: mockDetails };

    const server = http.createServer((req, res) => {
        const parsed = new URL(req.url, 'http://127.0.0.1');
        const pathname = parsed.pathname;

        if (pathname.startsWith('/.netlify/functions/')) {
            const fnName = pathname.replace('/.netlify/functions/', '');
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (fnName === 'fetch-questions') {
                const qType = parsed.searchParams.get('type') || '';
                if (qType === 'counts') {
                    res.end(JSON.stringify({ Initial: 1, Academie: 1, Poli: 2, BAC: 1, Diverse: 1, total: liveQuestions.length }));
                    return;
                }
                if (parsed.searchParams.get('admin') === 'true') {
                    res.end(JSON.stringify(adminQuestions));
                    return;
                }
                res.end(JSON.stringify(liveQuestions.map(({ correct_index, hint, ...safe }) => safe)));
                return;
            }

            if (fnName === 'check-user') {
                res.end(JSON.stringify({
                    exists: true,
                    hasCompletedInitial: true,
                    score: 80,
                    grade: '8.00',
                    totalPoints: 100,
                    phone_number: '0712345678',
                    gdpr_consent: true,
                    expires_at: '2030-01-01T00:00:00Z',
                }));
                return;
            }

            if (fnName === 'fetch-results') {
                if (parsed.searchParams.get('id')) {
                    res.end(JSON.stringify(mockResultFull));
                    return;
                }
                if (parsed.searchParams.get('summary') === 'true') {
                    res.end(JSON.stringify([mockResultSummary]));
                    return;
                }
                res.end(JSON.stringify([mockResultFull]));
                return;
            }

            if (fnName === 'fetch-mastery') {
                res.end(JSON.stringify({
                    username: 'elev.e2e',
                    mastery: {
                        Fundamente: { seen: 10, correct: 8, percentage: 80, subcategories: {} },
                        'Organizarea Datelor': { seen: 10, correct: 6, percentage: 60, subcategories: {} },
                        Subprograme: { seen: 5, correct: 4, percentage: 80, subcategories: {} },
                        Backtracking: { seen: 2, correct: 1, percentage: 50, subcategories: {} },
                        'Grafuri si Arbori': { seen: 5, correct: 3, percentage: 60, subcategories: {} },
                    },
                    daysSinceActive: 0,
                    avgRecentScore: 80,
                    totalTests: 1,
                    hasDailyToday: true,
                }));
                return;
            }

            if (fnName === 'manage-practice') {
                const action = parsed.searchParams.get('action') || '';
                if (action === 'get_coverage') {
                    res.end(JSON.stringify({
                        student_username: 'elev.e2e',
                        overall_percent: 10,
                        total_mastered: 1,
                        total_questions: liveQuestions.length,
                        categories: [
                            { category: 'Fundamente', total: 1, mastered: 0, percent: 0, subcategories: [] },
                            { category: 'Organizarea Datelor', total: 3, mastered: 1, percent: 33, subcategories: [] },
                            { category: 'Subprograme', total: 0, mastered: 0, percent: 0, subcategories: [] },
                            { category: 'Backtracking', total: 0, mastered: 0, percent: 0, subcategories: [] },
                            { category: 'Grafuri si Arbori', total: 1, mastered: 0, percent: 0, subcategories: [] },
                        ],
                        mastered_ids: [220],
                    }));
                    return;
                }
                if (action === 'get_session_questions') {
                    res.end(JSON.stringify({
                        category: parsed.searchParams.get('category') || 'Organizarea Datelor',
                        total_available: liveQuestions.length,
                        unmastered_count: liveQuestions.length,
                        all_mastered: false,
                        questions: liveQuestions.map(({ correct_index, hint, ...safe }) => safe),
                    }));
                    return;
                }
                res.end(JSON.stringify({ success: true, is_correct: true, correct_index: 0, hint: 'Matricea are $n \\times n$ elemente.' }));
                return;
            }

            if (fnName === 'manage-students') {
                res.end(JSON.stringify([
                    { id: 1, username: 'elev.e2e', phone_number: '0712345678', expires_at: '2030-01-01', gdpr_consent: true, created_at: new Date().toISOString(), has_password: true, is_password_hashed: true },
                ]));
                return;
            }

            if (fnName === 'submit-lead') {
                const chunks = [];
                req.on('data', c => chunks.push(c));
                req.on('end', () => {
                    let body = {};
                    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) {}
                    const qIds = Array.isArray(body.question_ids) ? body.question_ids : [];
                    const ans = Array.isArray(body.answers_json) ? body.answers_json : [];
                    const details = qIds.map((id, i) => {
                        const q = liveQuestions.find(x => x.id === id) || liveQuestions[0];
                        return {
                            number: i + 1,
                            id: q.id,
                            text: q.text,
                            code: q.code,
                            options: q.options_json,
                            studentAnswer: ans[i] !== undefined ? ans[i] : null,
                            correctAnswer: q.correct_index,
                            isCorrect: ans[i] === q.correct_index,
                            difficulty: q.difficulty,
                            category: q.category,
                            subcategory: q.subcategory,
                            image_url: q.image_url,
                            hint: q.hint
                        };
                    });
                    const correctCnt = details.filter(d => d.isCorrect).length;
                    const score = details.length ? Math.round((correctCnt / details.length) * 100) : 0;
                    res.end(JSON.stringify({
                        success: true,
                        score,
                        totalPoints: 100,
                        evaluatedDetails: details,
                        stats: { easy: { c: 0, t: 1 }, medium: { c: correctCnt, t: details.length }, hard: { c: 0, t: 0 } }
                    }));
                });
                return;
            }

            if (fnName === 'manage-assigned-tests' || fnName === 'manage-preset-tests' || fnName === 'manage-leads' || fnName === 'fetch-waiting-questions') {
                res.end(JSON.stringify([]));
                return;
            }

            res.end(JSON.stringify({ success: true }));
            return;
        }

        // Static files from public/
        let relPath = pathname === '/' ? '/index.html' : pathname;
        if (relPath === '/admin') relPath = '/admin.html';
        const safeRel = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
        let filePath = path.join(PUBLIC_DIR, safeRel);
        if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
            res.statusCode = 404;
            res.end('Not Found');
            return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
        fs.createReadStream(filePath).pipe(res);
    });

    return server;
}

async function launchBrowser() {
    const puppeteer = require('puppeteer');
    try {
        return await puppeteer.launch({
            headless: true,
            args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
        });
    } catch (firstErr) {
        const chromePaths = [
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        ];
        for (const exe of chromePaths) {
            if (fs.existsSync(exe)) {
                return await puppeteer.launch({
                    executablePath: exe,
                    headless: true,
                    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
                });
            }
        }
        throw firstErr;
    }
}

function assert(cond, msg) {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function run() {
    const env = loadEnv();
    console.log('1. Fetching live screenshot questions (220, 169, 93, 1806, 378) read-only from Supabase...');
    const liveQuestions = await fetchTargetQuestionsFromSupabase(env);
    console.log(`   Loaded ${liveQuestions.length} live questions: ${liveQuestions.map(q => '#' + q.id).join(', ')}`);

    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

    const server = buildMockServer(liveQuestions);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;
    console.log(`2. Local mock E2E server listening at ${baseUrl}`);

    let browser = null;
    try {
        browser = await launchBrowser();

        // ==================== A. STUDENT SPA (DESKTOP + MOBILE + HISTORY) ====================
        const page = await browser.newPage();
        const studentErrors = [];
        page.on('pageerror', err => studentErrors.push(`pageerror: ${err.message}`));
        page.on('console', msg => {
            if (msg.type() === 'error') studentErrors.push(`console.error: ${msg.text()}`);
        });

        await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
        await page.goto(baseUrl + '/', { waitUntil: 'networkidle2', timeout: 20000 });

        // Viewport accessibility check
        const viewportMeta = await page.evaluate(() => {
            const m = document.querySelector('meta[name="viewport"]');
            return m ? m.getAttribute('content') || '' : '';
        });
        assert(!viewportMeta.includes('user-scalable=no'), 'index.html viewport does not disable user scaling');

        const rendererLoaded = await page.evaluate(() => Boolean(window.AcaDeRenderer && window.renderMathInElement));
        assert(rendererLoaded, 'AcaDeRenderer and KaTeX auto-render loaded on index.html');

        // Phase 4 Welcome Mini-Demo interaction & overflow check (Desktop + Mobile 390x844)
        const welcomeDeskOverflow = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth }));
        assert(welcomeDeskOverflow.scrollW <= welcomeDeskOverflow.innerW + 2, `Welcome desktop no horizontal overflow (${welcomeDeskOverflow.scrollW} <= ${welcomeDeskOverflow.innerW})`);
        await page.click('#welcome-mini-demo .mini-demo-opt:nth-child(2)');
        const demoFeedback = await page.evaluate(() => {
            const fb = document.getElementById('welcome-demo-feedback');
            return fb ? { visible: window.getComputedStyle(fb).display !== 'none', text: fb.innerText } : { visible: false, text: '' };
        });
        assert(demoFeedback.visible && demoFeedback.text.includes('Corect!'), 'Welcome mini-demo shows feedback on option B');

        await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
        await sleep(150);
        const welcomeMobOverflow = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth }));
        assert(welcomeMobOverflow.scrollW <= welcomeMobOverflow.innerW + 2, `Welcome mobile 390px no horizontal overflow (${welcomeMobOverflow.scrollW} <= ${welcomeMobOverflow.innerW})`);
        await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
        await sleep(150);

        // Start public initial quiz through real DOM UI
        await page.click('#btn-public-initial');
        await page.waitForSelector('#start-first-name', { timeout: 5000 });
        await page.type('#start-first-name', 'Ana');
        await page.type('#start-last-name', 'E2E');
        await page.type('#start-phone', '0712345678');
        const gdprChecked = await page.$eval('#start-gdpr', el => el.checked);
        if (!gdprChecked) await page.click('#start-gdpr');
        await page.click('#btn-start-lead-submit');
        await page.waitForSelector('#screen-quiz.active #question-text', { timeout: 8000 });
        await sleep(500);

        // Phase 4 Realistic Exam Simulator checks: progress text visible, palette pills, free skip, flag, jump back
        const simInitial = await page.evaluate(() => {
            const pt = document.getElementById('progress-text');
            const nextBtn = document.getElementById('btn-next');
            const pills = document.querySelectorAll('#quiz-nav-palette .quiz-palette-pill');
            return {
                progressVisible: pt ? window.getComputedStyle(pt).display !== 'none' : false,
                progressText: pt ? pt.innerText.trim() : '',
                nextEnabledBeforeAnswer: nextBtn ? !nextBtn.disabled : false,
                pillCount: pills.length
            };
        });
        assert(simInitial.progressVisible && simInitial.progressText.includes('1 din 5'), `Progress text visible (${simInitial.progressText})`);
        assert(simInitial.nextEnabledBeforeAnswer, 'Free navigation: #btn-next is enabled before answering');
        assert(simInitial.pillCount === liveQuestions.length, `Question navigator palette renders ${liveQuestions.length} pills`);

        // Flag Q1, skip to Q2 without answering Q1, verify mobile overflow with palette+flag, then jump back to Q1
        await page.click('#btn-flag-question');
        const flagActive = await page.$eval('#btn-flag-question', el => el.classList.contains('active'));
        assert(flagActive, 'Flag button marks Q1 as active');
        await page.click('#btn-next');
        await sleep(200);
        const qNumAfterSkip = await page.$eval('#question-number', el => el.innerText.trim());
        assert(qNumAfterSkip === '02', `Skipping unanswered Q1 advances to Q2 (got ${qNumAfterSkip})`);

        await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
        await sleep(150);
        const simMobOverflow = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth }));
        assert(simMobOverflow.scrollW <= simMobOverflow.innerW + 2, `Quiz mobile 390px with palette+flag has no horizontal overflow (${simMobOverflow.scrollW} <= ${simMobOverflow.innerW})`);
        await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
        await sleep(150);

        await page.click('#quiz-nav-palette .quiz-palette-pill:nth-child(1)');
        await sleep(200);
        const qNumAfterJump = await page.$eval('#question-number', el => el.innerText.trim());
        assert(qNumAfterJump === '01', `Clicking palette pill #1 jumps back to Q1 (got ${qNumAfterJump})`);
        // Unflag Q1 cleanly before stepping through
        await page.click('#btn-flag-question');

        // Step through the 5 questions in exact server order: [220, 169, 93, 1806, 592]
        const qInspections = [];
        for (let idx = 0; idx < liveQuestions.length; idx++) {
            const expectedId = liveQuestions[idx].id;
            await sleep(250);

            const snap = await page.evaluate(() => {
                const qt = document.getElementById('question-text');
                const cw = document.getElementById('code-wrapper');
                const cc = document.getElementById('code-content');
                const opts = Array.from(document.querySelectorAll('#options-container .option-card'));
                return {
                    textInner: qt ? qt.innerText : '',
                    textKatexCount: qt ? qt.querySelectorAll('.katex').length : 0,
                    textKatexDisplayCount: qt ? qt.querySelectorAll('.katex-display').length : 0,
                    codeVisible: cw ? window.getComputedStyle(cw).display !== 'none' : false,
                    codeInner: cc ? cc.innerText : '',
                    codeTokens: cc ? cc.querySelectorAll('.token').length : 0,
                    options: opts.map(o => {
                        const ot = o.querySelector('.option-text');
                        return {
                            inner: ot ? ot.innerText : '',
                            katexCount: ot ? ot.querySelectorAll('.katex').length : 0,
                            hasCodeClass: ot ? ot.classList.contains('code-option') : false,
                            tokens: ot ? ot.querySelectorAll('.token').length : 0,
                        };
                    }),
                };
            });
            qInspections.push({ expectedId, ...snap });

            if (expectedId === 220) {
                assert(snap.textKatexCount > 0, '#220 renders KaTeX matrix in #question-text');
                assert(!snap.textInner.includes('\\begin{bmatrix}') && !snap.textInner.includes('\\begin{pmatrix}'), '#220 has no raw LaTeX matrix');
                assert(snap.codeVisible && snap.codeInner.includes('p1'), '#220 shows restored C++ code');
                assert(snap.codeTokens > 0, '#220 applies Prism syntax highlighting');
            } else if (expectedId === 169) {
                assert(snap.options.length === 4, '#169 renders 4 options');
                assert(snap.options.every(o => o.katexCount > 0), '#169 renders KaTeX matrix on all 4 options');
                assert(snap.options.every(o => !o.inner.includes('\\begin{bmatrix}') && !o.inner.includes('\\begin{matrix}')), '#169 has no raw LaTeX matrix');
                assert(snap.options.every(o => !o.hasCodeClass), '#169 matrix options do NOT get .code-option');
                await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'student_q169_desktop.png') });
            } else if (expectedId === 93) {
                assert(snap.codeVisible && snap.codeInner.split('\n').length >= 3, '#93 renders multi-line C++ code');
                assert(!snap.codeInner.includes('\\n'), '#93 has no literal \\n in code block');
            } else if (expectedId === 1806) {
                assert(snap.textKatexDisplayCount > 0 && snap.textKatexCount > 1, '#1806 renders display + inline KaTeX');
                assert(!snap.textInner.includes('\\begin{bmatrix}') && !snap.textInner.includes('\\begin{pmatrix}') && !snap.textInner.includes('$i$'), '#1806 has no raw LaTeX tokens');
                assert(snap.codeVisible && snap.codeTokens > 0, '#1806 highlights C++ code via Prism');

                // Mobile viewport overflow check on #1806
                await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
                await sleep(250);
                const mobileOverflow = await page.evaluate(() => ({
                    scrollW: document.documentElement.scrollWidth,
                    innerW: window.innerWidth,
                }));
                assert(mobileOverflow.scrollW <= mobileOverflow.innerW + 2, `Mobile #1806 horizontal overflow check (${mobileOverflow.scrollW} <= ${mobileOverflow.innerW})`);
                await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'student_q1806_mobile.png') });
                await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
                await sleep(200);
            } else if (expectedId === 378) {
                assert(snap.options.every(o => o.hasCodeClass && o.tokens > 0), '#378 renders multi-line code options with Prism tokens');
                assert(snap.options.every(o => o.inner.includes('\n')), '#378 formats code options across multiple lines');
            }

            if (idx < liveQuestions.length - 1) {
                await page.click('#options-container .option-card');
                await page.click('#btn-next');
            } else {
                // Answer last question, verify Pre-Submit Review Modal opens and submits to Guest Conversion CTA
                await page.click('#options-container .option-card');
                await page.click('#btn-next');
                await page.waitForSelector('#modal-pre-submit', { timeout: 5000 });
                const preSubmitVisible = await page.evaluate(() => {
                    const m = document.getElementById('modal-pre-submit');
                    return m ? window.getComputedStyle(m).display !== 'none' : false;
                });
                assert(preSubmitVisible, 'Pre-submit review modal opens on last question');
                await page.click('#modal-pre-submit .btn-primary');
                await page.waitForSelector('#screen-results.active .guest-cta-card', { timeout: 8000 });
                const guestCta = await page.evaluate(() => {
                    const link = document.querySelector('.guest-cta-card a[href*="wa.me/40740842820"]');
                    const printBtn = document.querySelector('.guest-cta-card button[onclick*="print"]');
                    return {
                        waHref: link ? link.getAttribute('href') : '',
                        hasPrintBtn: Boolean(printBtn)
                    };
                });
                assert(guestCta.waHref.includes('wa.me/40740842820') && guestCta.waHref.includes('Ana'), 'Guest CTA WhatsApp link includes personalized name Ana');
                assert(guestCta.hasPrintBtn, 'Guest CTA includes Save Report (PDF) button');
            }
        }
        console.log('   ✔ Student Quiz Desktop & Mobile checks + Phase 4 Simulator/Pre-Submit/Guest CTA passed for #220, #169, #93, #1806, #378');

        // Student History view (KaTeX + non-collapsing details body click)
        await page.evaluate(() => {
            localStorage.setItem('active_student_username', 'elev.e2e');
            localStorage.setItem('active_student_id', '1');
            localStorage.setItem('active_student_token', 'mock-jwt');
        });
        await page.reload({ waitUntil: 'networkidle2', timeout: 20000 });
        await page.waitForSelector('#screen-dashboard', { timeout: 8000 });
        await page.evaluate(() => window.showSituatiaMea && window.showSituatiaMea());
        await page.waitForSelector('#history-details-9001', { timeout: 8000 });
        await page.evaluate(() => window.toggleHistoryDetails && window.toggleHistoryDetails('history-details-9001'));
        await sleep(350);

        const histState = await page.evaluate(() => {
            const box = document.getElementById('history-details-9001');
            if (!box) return null;
            return {
                display: window.getComputedStyle(box).display,
                katexCount: box.querySelectorAll('.katex').length,
                prismTokens: box.querySelectorAll('.token').length,
            };
        });
        assert(histState && histState.display !== 'none', 'History accordion expands on click');
        assert(histState.katexCount > 0 && histState.prismTokens > 0, 'History details renders KaTeX math and Prism code');

        // Clicking inside #history-details-9001 must NOT collapse accordion
        await page.click('#history-details-9001');
        const stillOpenDisplay = await page.$eval('#history-details-9001', el => window.getComputedStyle(el).display);
        assert(stillOpenDisplay !== 'none', 'Clicking inside history details body does NOT collapse accordion');
        assert(studentErrors.length === 0, `Zero console/page errors on Student SPA (got: ${studentErrors.join(' | ')})`);
        console.log('   ✔ Student History & Accordion checks passed (0 console errors)');

        // ==================== B. ADMIN PANEL (MODULAR SCRIPTS + LAZY RENDERING + MODAL) ====================
        const adminPage = await browser.newPage();
        const adminErrors = [];
        adminPage.on('pageerror', err => adminErrors.push(`pageerror: ${err.message}`));
        adminPage.on('console', msg => {
            if (msg.type() === 'error') adminErrors.push(`console.error: ${msg.text()}`);
        });

        await adminPage.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
        await adminPage.goto(baseUrl + '/admin.html?token=e2e-mock-admin', { waitUntil: 'networkidle2', timeout: 20000 });
        await adminPage.waitForSelector('#situatie-students-grid', { timeout: 8000 });
        await sleep(400);

        const adminGlobals = await adminPage.evaluate(() => ({
            openDetailsModal: typeof window.openDetailsModal,
            toggleSubcategory: typeof window.toggleSubcategory,
            renderQuestions: typeof window.renderQuestions,
            loadQuestionsCounts: typeof window.loadQuestionsCounts,
        }));
        assert(
            adminGlobals.openDetailsModal === 'function' &&
            adminGlobals.toggleSubcategory === 'function' &&
            adminGlobals.renderQuestions === 'function',
            'All modular admin globals bound on window'
        );

        // Verify lazy-rendering in Intrebari tab
        await adminPage.click('#btn-tab-intrebari');
        await adminPage.waitForSelector('#wrapper-questions .subcategory-header', { timeout: 8000 });
        await sleep(250);

        const beforeExpand = await adminPage.$eval('#wrapper-questions .questions-list', el => ({
            rendered: el.dataset.rendered,
            childrenCount: el.children.length,
            isOpen: el.classList.contains('open'),
        }));
        assert(beforeExpand.rendered === '0' && beforeExpand.childrenCount === 0 && !beforeExpand.isOpen, 'Admin Intrebari: collapsed subcategory uses empty lazy placeholder (data-rendered=0)');

        await adminPage.click('#wrapper-questions .subcategory-header');
        await sleep(250);
        const afterExpand = await adminPage.$eval('#wrapper-questions .questions-list', el => ({
            rendered: el.dataset.rendered,
            childrenCount: el.children.length,
            isOpen: el.classList.contains('open'),
            katexCount: el.querySelectorAll('.katex').length,
        }));
        assert(afterExpand.rendered === '1' && afterExpand.childrenCount > 0 && afterExpand.isOpen, 'Admin Intrebari: expanding subcategory hydrates .question-item cards dynamically');

        // Verify Admin Result Details modal (renders KaTeX + Prism across all 5 questions)
        await adminPage.evaluate(() => window.openDetailsModal(9001));
        await adminPage.waitForSelector('#modal-details #details-list', { timeout: 5000 });
        await sleep(350);

        const modalMetrics = await adminPage.$eval('#details-list', el => ({
            innerText: el.innerText,
            katexCount: el.querySelectorAll('.katex').length,
            prismTokens: el.querySelectorAll('.token').length,
        }));
        assert(modalMetrics.katexCount > 0 && modalMetrics.prismTokens > 0, 'Admin Details modal renders KaTeX & Prism cleanly');
        assert(!modalMetrics.innerText.includes('\\begin{matrix}') && !modalMetrics.innerText.includes('\\begin{pmatrix}'), 'Admin Details modal has zero unrendered LaTeX matrices');
        await adminPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'admin_details_modal.png') });

        assert(adminErrors.length === 0, `Zero console/page errors on Admin Panel (got: ${adminErrors.join(' | ')})`);
        console.log('   ✔ Admin Panel modular scripts, lazy-rendering & Details modal passed (0 console errors)');

        console.log('\nALL E2E RENDERING & FUNCTIONAL VERIFICATIONS PASSED 100%!');
    } finally {
        if (browser) await browser.close().catch(() => {});
        server.close();
    }
}

run().catch(err => {
    console.error('\n❌ E2E VERIFICATION FAILED:', err);
    process.exit(1);
});
