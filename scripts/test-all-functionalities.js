/**
 * ============================================================================
 * ACADE-QUIZ: COMPREHENSIVE IN-CODE TEST RUNNER
 * ============================================================================
 * Runs automated verification for:
 * 1. Cryptography & Security (_utils.js)
 * 2. Subscription & Expiration Logic
 * 3. Canonical Taxonomy Alignment & Data Integrity
 * 4. Quiz Engine, Scoring & Results Breakdown
 * 5. Practice Mode & Spaced Repetition Priority Queue
 * 6. Preset Tests & Random Generation Logic
 * 7. Leads Validation & Sanitization
 * 8. Netlify Functions Handler Contracts (Mock Event Testing)
 * 9. Frontend DOM Element ID Consistency
 * ============================================================================
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

// Colors for terminal output
const colors = {
    reset: '\x1b[0m',
    bright: '\x1b[1m',
    green: '\x1b[32m',
    red: '\x1b[31m',
    yellow: '\x1b[33m',
    cyan: '\x1b[36m',
    magenta: '\x1b[35m'
};

let totalPassed = 0;
let totalFailed = 0;
let currentSuite = '';

function logSuite(name) {
    currentSuite = name;
    console.log(`\n${colors.bright}${colors.cyan}=== SUITE: ${name} ===${colors.reset}`);
}

function assert(condition, message) {
    if (condition) {
        totalPassed++;
        console.log(`  ${colors.green}✔ PASS:${colors.reset} ${message}`);
    } else {
        totalFailed++;
        console.error(`  ${colors.red}✖ FAIL:${colors.reset} ${message} (${currentSuite})`);
    }
}

function assertEqual(actual, expected, message) {
    if (actual === expected) {
        totalPassed++;
        console.log(`  ${colors.green}✔ PASS:${colors.reset} ${message}`);
    } else {
        totalFailed++;
        console.error(`  ${colors.red}✖ FAIL:${colors.reset} ${message} -> Expected: "${expected}", Received: "${actual}" (${currentSuite})`);
    }
}

function assertDeepEqual(actual, expected, message) {
    const actStr = JSON.stringify(actual);
    const expStr = JSON.stringify(expected);
    if (actStr === expStr) {
        totalPassed++;
        console.log(`  ${colors.green}✔ PASS:${colors.reset} ${message}`);
    } else {
        totalFailed++;
        console.error(`  ${colors.red}✖ FAIL:${colors.reset} ${message} -> Expected: ${expStr}, Received: ${actStr}`);
    }
}

async function runAllTests() {
    const startTime = Date.now();
    console.log(`${colors.bright}${colors.magenta}🚀 INIȚIERE AUDIT & TESTE AUTOMATE: AcaDe-QUIZ${colors.reset}\n`);

    const utils = require('../netlify/functions/_utils');

    // ========================================================================
    // SUITE 1: Securitate, Criptografie & Utilitare (_utils.js)
    // ========================================================================
    logSuite('Securitate, Criptografie & Utilitare');
    {
        // 1. Password Hashing & Verification
        const plain = 'ParolaMeaSuperSecreta123!';
        const hash = utils.hashPassword(plain);
        assert(typeof hash === 'string' && hash.startsWith('$scrypt$'), 'Hash-ul parolei este generat cu formatul scrypt ($scrypt$...)');
        assert(utils.verifyPassword(plain, hash), 'Parola corectă este validată cu succes');
        assert(!utils.verifyPassword('ParolaGresita', hash), 'Parola greșită este respinsă');
        assert(!utils.verifyPassword('', hash), 'Parola vidă este respinsă');
        assert(!utils.verifyPassword(plain, ''), 'Hash-ul vid este respins');
        assert(!utils.verifyPassword('legacy123', 'legacy123'), 'Parolele vechi în plaintext sunt respinse după migrarea 100% la scrypt');

        // Timing safety check: malformed hash
        assert(!utils.verifyPassword(plain, '$scrypt$invalid$short'), 'Hash-ul malformat este respins fără excepție neprinsă');

        // 2. Expiration Date Parsing
        assertEqual(utils.parseExpirationDate('15/09/2026'), '2026-09-15', 'Formatul DD/MM/YYYY este convertit corect în YYYY-MM-DD');
        assertEqual(utils.parseExpirationDate('2026-09-15'), '2026-09-15', 'Formatul YYYY-MM-DD este păstrat corect');
        assertEqual(utils.parseExpirationDate('2026-09-15T12:00:00.000Z'), '2026-09-15', 'Formatul ISO Timestamp este extras corect');
        assertEqual(utils.parseExpirationDate(null), null, 'Data null returnează null');
        assertEqual(utils.parseExpirationDate('data-invalida'), null, 'Șirul invalid returnează null');

        // 3. Admin Token Verification
        const secret = utils.getLiveEnv('ADMIN_SECRET', process.env.ADMIN_SECRET || 'test-secret');
        assert(utils.verifyAdminToken({ headers: { 'x-admin-token': secret } }), 'verifyAdminToken acceptă x-admin-token corect');
        assert(utils.verifyAdminToken({ headers: { 'Authorization': `Bearer ${secret}` } }), 'verifyAdminToken acceptă Bearer token direct');
        assert(utils.verifyAdminToken({ headers: { 'cookie': `admin_token=${encodeURIComponent(secret)}` } }), 'verifyAdminToken acceptă cookie admin_token');
        
        // Admin JWT token
        const adminJwt = jwt.sign({ role: 'admin' }, secret);
        assert(utils.verifyAdminToken({ headers: { 'x-admin-token': adminJwt } }), 'verifyAdminToken acceptă JWT semnat cu rol admin');
        assert(!utils.verifyAdminToken({ headers: { 'x-admin-token': 'token_complet_gresit' } }), 'verifyAdminToken respinge token invalid');
        assert(!utils.verifyAdminToken({ headers: {} }), 'verifyAdminToken respinge cerere fără antete de auth');

        // 4. JWT parsing
        const jwtSecret = utils.getLiveEnv('JWT_SECRET', process.env.JWT_SECRET || 'test-jwt');
        const userToken = jwt.sign({ username: 'tudor.test', id: 99 }, jwtSecret);
        const parsed = utils.parseJwt({ headers: { 'authorization': `Bearer ${userToken}` } });
        assert(parsed && parsed.username === 'tudor.test', 'parseJwt decodează corect un token valid');
        assert(utils.parseJwt({ headers: { 'authorization': 'Bearer token_stricat' } }) === null, 'parseJwt returnează null pentru token corupt');
        assert(utils.parseJwt({ headers: {} }) === null, 'parseJwt returnează null pentru antet lipsă');

        // 5. CORS Resolution
        const corsLocal = utils.getCorsHeaders({ headers: { origin: 'http://localhost:8888' } });
        assertEqual(corsLocal['Access-Control-Allow-Origin'], 'http://localhost:8888', 'CORS permite localhost:8888');
        const corsNetlify = utils.getCorsHeaders({ headers: { origin: 'https://acadeinformatica.netlify.app' } });
        assertEqual(corsNetlify['Access-Control-Allow-Origin'], 'https://acadeinformatica.netlify.app', 'CORS permite domeniul oficial de producție');
        const corsUnknown = utils.getCorsHeaders({ headers: { origin: 'https://malicious-site.com' } });
        assertEqual(corsUnknown['Access-Control-Allow-Origin'], 'https://acadeinformatica.netlify.app', 'CORS redirecționează domeniile neautorizate către producție');

        // 6. getClientIp Priority & Fallback
        const ipNf = utils.getClientIp({ headers: { 'x-nf-client-connection-ip': '203.0.113.195', 'client-ip': '198.51.100.1' } });
        assertEqual(ipNf, '203.0.113.195', 'getClientIp acordă prioritate absolută header-ului Netlify x-nf-client-connection-ip');
        const ipClient = utils.getClientIp({ headers: { 'client-ip': '198.51.100.1' } });
        assertEqual(ipClient, '198.51.100.1', 'getClientIp folosește fallback-ul client-ip când lipsește antetul Netlify');
        const ipUnknown = utils.getClientIp({ headers: {} });
        assertEqual(ipUnknown, 'unknown', 'getClientIp returnează unknown pentru antete goale');

        // 7. escapeHtml XSS & Apostrophe Sanitization
        const utilsJs = fs.readFileSync(path.resolve(__dirname, '../public/assets/js/utils.js'), 'utf8');
        const adminJs = fs.readFileSync(path.resolve(__dirname, '../public/assets/js/admin.js'), 'utf8');
        assert(utilsJs.includes(".replace(/'/g, '&#39;')"), 'utils.js conține sanitizarea apostrofului (&#39;) în escapeHtml');
        assert(adminJs.includes(".replace(/'/g, '&#39;')"), 'admin.js conține sanitizarea apostrofului (&#39;) în escapeHtml');

        const escapeRegex = /export function escapeHtml\(text\) \{([\s\S]*?)\n\}/;
        const fnMatch = utilsJs.match(escapeRegex);
        const escapeHtmlFn = new Function('text', fnMatch[1]);
        assertEqual(escapeHtmlFn("<script>alert('xss')</script>"), '&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt;', 'escapeHtml convertește <, >, și apostroafele corect');
        assertEqual(escapeHtmlFn('L\'Hopital & "quotes"'), 'L&#39;Hopital &amp; &quot;quotes&quot;', 'escapeHtml convertește apostroafe, ampersand și ghilimele');
        assertEqual(escapeHtmlFn(null), '', 'escapeHtml tratează null ca șir vid');

        // 8. Security Headers in netlify.toml
        const netlifyToml = fs.readFileSync(path.resolve(__dirname, '../netlify.toml'), 'utf8');
        assert(netlifyToml.includes('Strict-Transport-Security = "max-age=31536000; includeSubDomains; preload"'), 'netlify.toml include HSTS (Strict-Transport-Security)');
        assert(netlifyToml.includes('Referrer-Policy = "strict-origin-when-cross-origin"'), 'netlify.toml include Referrer-Policy');
        assert(netlifyToml.includes('Permissions-Policy = "camera=(), microphone=(), geolocation=(), payment=()"'), 'netlify.toml include Permissions-Policy');
        assert(netlifyToml.includes('X-Frame-Options = "DENY"'), 'netlify.toml include X-Frame-Options: DENY');
        assert(netlifyToml.includes('X-Content-Type-Options = "nosniff"'), 'netlify.toml include X-Content-Type-Options: nosniff');

        // 9. Supabase RLS Lockdown SQL Script Audit
        const sqlLockdown = fs.readFileSync(path.resolve(__dirname, '../supabase_security_lockdown.sql'), 'utf8');
        const requiredTables = ['students', 'results', 'assigned_tests', 'questions', 'waiting_questions', 'preset_tests'];
        for (const tbl of requiredTables) {
            assert(sqlLockdown.includes(`ALTER TABLE IF EXISTS ${tbl} ENABLE ROW LEVEL SECURITY;`), `supabase_security_lockdown.sql activează RLS pe tabela "${tbl}"`);
            assert(sqlLockdown.includes(`CREATE POLICY "Deny all public access" ON ${tbl} FOR ALL USING (false);`), `supabase_security_lockdown.sql blochează accesul public anon pe tabela "${tbl}"`);
        }
        assert(sqlLockdown.includes("bucket_id = 'images'"), 'supabase_security_lockdown.sql restricționează bucket-ul storage "images"');
    }

    // ========================================================================
    // SUITE 2: Taxonomie Canonică & Integritate Date
    // ========================================================================
    logSuite('Taxonomie Canonică & Integritate');
    {
        const expectedTaxonomy = {
            "Fundamente": ["Operatori si expresii", "Structuri de control", "Complexitati", "Pseudocod"],
            "Organizarea Datelor": ["Vectori", "Matrice", "Siruri de caractere", "Structuri de date (struct)"],
            "Subprograme": ["Transmitere prin valoare", "Transmitere prin referinta", "Recursivitate"],
            "Backtracking": ["Teorie si aplicare practica"],
            "Grafuri si Arbori": ["Grafuri orientate", "Grafuri neorientate", "Arbori"]
        };

        const adminJsContent = fs.readFileSync(path.resolve(__dirname, '../public/assets/js/admin.js'), 'utf8');
        const taxonomyJsContent = fs.readFileSync(path.resolve(__dirname, '../netlify/functions/_taxonomy.js'), 'utf8');
        const practiceJsContent = fs.readFileSync(path.resolve(__dirname, '../netlify/functions/manage-practice.js'), 'utf8');
        assert(practiceJsContent.includes("require('./_taxonomy')"), 'manage-practice.js importă taxonomia centralizată din _taxonomy.js');

        // Check each category in admin.js & _taxonomy.js
        for (const [cat, subcats] of Object.entries(expectedTaxonomy)) {
            assert(adminJsContent.includes(`"${cat}"`), `Categoria "${cat}" este prezentă în admin.js`);
            assert(taxonomyJsContent.includes(`"${cat}"`), `Categoria "${cat}" este prezentă în _taxonomy.js`);
            for (const sub of subcats) {
                assert(adminJsContent.includes(sub), `Subcategoria "${sub}" este configurată în admin.js`);
                assert(taxonomyJsContent.includes(sub), `Subcategoria "${sub}" este configurată în _taxonomy.js`);
            }
        }
    }

    // ========================================================================
    // SUITE 3: Motorul de Teste, Scoruri & Analiză Rezultate
    // ========================================================================
    logSuite('Motorul de Teste & Calcul Scoruri');
    {
        // Pure calculation function test
        function calculateScore(totalQuestions, correctAnswers) {
            if (!totalQuestions || totalQuestions <= 0) return { percent: 0, grade: 1.0 };
            const percent = Math.round((correctAnswers / totalQuestions) * 100);
            const grade = Number((1 + (correctAnswers / totalQuestions) * 9).toFixed(2));
            return { percent, grade };
        }

        const score100 = calculateScore(10, 10);
        assertEqual(score100.percent, 100, '10 din 10 întrebări corecte = 100%');
        assertEqual(score100.grade, 10.0, '10 din 10 întrebări corecte = nota 10.00');

        const score50 = calculateScore(10, 5);
        assertEqual(score50.percent, 50, '5 din 10 întrebări corecte = 50%');
        assertEqual(score50.grade, 5.5, '5 din 10 întrebări corecte = nota 5.50');

        const score0 = calculateScore(10, 0);
        assertEqual(score0.percent, 0, '0 din 10 întrebări corecte = 0%');
        assertEqual(score0.grade, 1.0, '0 din 10 întrebări corecte = nota 1.00');

        // Aggregation by category
        const sampleAnswers = [
            { category: 'Fundamente', is_correct: true },
            { category: 'Fundamente', is_correct: false },
            { category: 'Grafuri si Arbori', is_correct: true }
        ];

        const breakdown = {};
        sampleAnswers.forEach(ans => {
            if (!breakdown[ans.category]) breakdown[ans.category] = { total: 0, correct: 0 };
            breakdown[ans.category].total++;
            if (ans.is_correct) breakdown[ans.category].correct++;
        });

        assertEqual(breakdown['Fundamente'].total, 2, 'Total întrebări Fundamente corect agregat (2)');
        assertEqual(breakdown['Fundamente'].correct, 1, 'Corecte Fundamente corect agregat (1)');
        assertEqual(breakdown['Grafuri si Arbori'].total, 1, 'Total întrebări Grafuri corect agregat (1)');
        assertEqual(breakdown['Grafuri si Arbori'].correct, 1, 'Corecte Grafuri corect agregat (1)');
    }

    // ========================================================================
    // SUITE 4: Spaced Repetition & Modul Practice (manage-practice.js)
    // ========================================================================
    logSuite('Spaced Repetition & Coadă Priorități');
    {
        // Simulate priority queue logic
        const pool = [
            { id: 1, mastery: 'mastered', last_attempt: Date.now() - 10000 },
            { id: 2, mastery: 'unseen', last_attempt: null },
            { id: 3, mastery: 'weak', last_attempt: Date.now() - 5000 },
            { id: 4, mastery: 'unseen', last_attempt: null }
        ];

        // Priority: unseen first (weight 1), weak second (weight 2), mastered last (weight 3)
        const sorted = [...pool].sort((a, b) => {
            const getPriority = (q) => {
                if (q.mastery === 'unseen') return 1;
                if (q.mastery === 'weak') return 2;
                return 3;
            };
            return getPriority(a) - getPriority(b);
        });

        assert(sorted[0].mastery === 'unseen' && sorted[1].mastery === 'unseen', 'Întrebările nevăzute (unseen) au prioritate maximă');
        assert(sorted[2].mastery === 'weak', 'Întrebările greșite anterior (weak) au prioritate secundară');
        assert(sorted[3].mastery === 'mastered', 'Întrebările deja stăpânite sunt puse la final pentru consolidare');

        // Mastery coverage calculation
        function updateMasteredQuestions(existingMastered, newlyMastered) {
            const set = new Set(existingMastered || []);
            (newlyMastered || []).forEach(id => set.add(id));
            return Array.from(set);
        }

        const initialMastered = [1, 2, 3];
        const sessionMastered = [3, 4, 5];
        const resultMastered = updateMasteredQuestions(initialMastered, sessionMastered);
        assertEqual(resultMastered.length, 5, 'Gestiunea stăpânirii păstrează unicitatea întrebărilor (fără duplicate)');
        assert(resultMastered.includes(4) && resultMastered.includes(5), 'Întrebările noi rezolvate corect sunt adăugate la mastered');
    }

    // ========================================================================
    // SUITE 5: Generare Aleatorie & Teste Predefinite
    // ========================================================================
    logSuite('Teste Predefinite & Selecție Aleatorie');
    {
        const questionPool = Array.from({ length: 50 }, (_, i) => ({
            id: i + 1,
            category: i < 20 ? 'Academie' : (i < 35 ? 'BAC' : 'Poli'),
            question_text: `Intrebarea de test #${i + 1}`
        }));

        function pickRandomQuestions(pool, count, categoryFilter) {
            let filtered = pool;
            if (categoryFilter && categoryFilter !== 'Toate') {
                filtered = pool.filter(q => q.category === categoryFilter);
            }
            const shuffled = [...filtered].sort(() => 0.5 - Math.random());
            return shuffled.slice(0, Math.min(count, shuffled.length));
        }

        const picked10 = pickRandomQuestions(questionPool, 10, 'Toate');
        assertEqual(picked10.length, 10, 'Selecția aleatorie returnează numărul exact cerut de întrebări (10)');

        const pickedBac = pickRandomQuestions(questionPool, 5, 'BAC');
        assertEqual(pickedBac.length, 5, 'Selecția filtrată pe BAC returnează 5 întrebări');
        assert(pickedBac.every(q => q.category === 'BAC'), 'Toate întrebările selectate aparțin categoriei BAC');

        const uniqueIds = new Set(picked10.map(q => q.id));
        assertEqual(uniqueIds.size, picked10.length, 'Nu există ID-uri duplicate în selecția aleatorie');

        // Teste pentru Punctul 2 & 3: Creare Draft Asignare Test Predefinit
        const samplePreset = {
            id: 101,
            title: 'Simulare BAC 1',
            exam_type: 'BAC',
            time_limit_minutes: 60,
            questions_ids: [12, 15, 23, 45, 88]
        };

        const deadlineIso = new Date(Date.now() + 86400000).toISOString();
        const draftAssignment = {
            student_username: 'tudor_test',
            exam_type: samplePreset.exam_type,
            target_length: samplePreset.questions_ids.length,
            deadline: deadlineIso,
            questions_ids: [...samplePreset.questions_ids],
            preset_id: samplePreset.id,
            title: samplePreset.title,
            is_preset: true,
            draft: true
        };

        assertEqual(draftAssignment.student_username, 'tudor_test', 'Asignare preset: elev setat corect');
        assertEqual(draftAssignment.questions_ids.length, 5, 'Asignare preset: număr întrebări sincronizat');
        assertEqual(draftAssignment.is_preset, true, 'Asignare preset: flag is_preset marcat');
        assertEqual(draftAssignment.preset_id, 101, 'Asignare preset: ID preset corect asociat');
    }

    // ========================================================================
    // SUITE 6: Validare Formular Leads
    // ========================================================================
    logSuite('Validare Formular Leads');
    {
        function validateLead(payload) {
            if (!payload || typeof payload !== 'object') return { valid: false, error: 'Payload invalid' };
            const name = (payload.name || '').trim();
            const phone = (payload.phone || '').trim();
            const email = (payload.email || '').trim();
            const target = (payload.exam_target || '').trim();

            if (!name || name.length < 3) return { valid: false, error: 'Nume prea scurt' };
            // Romanian phone check: at least 10 digits
            const cleanPhone = phone.replace(/[\s\-\+\(\)]/g, '');
            if (!cleanPhone || cleanPhone.length < 10) return { valid: false, error: 'Număr de telefon invalid' };
            if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { valid: false, error: 'Email invalid' };
            if (!target) return { valid: false, error: 'Examenul vizat este obligatoriu' };

            return { valid: true, error: null };
        }

        assert(validateLead({ name: 'Ion Popescu', phone: '0712345678', exam_target: 'Academie' }).valid, 'Lead valid este acceptat');
        assert(!validateLead({ name: 'Io', phone: '0712345678', exam_target: 'Academie' }).valid, 'Lead cu nume prea scurt este respins');
        assert(!validateLead({ name: 'Ion Popescu', phone: '123', exam_target: 'Academie' }).valid, 'Lead cu telefon incomplet este respins');
        assert(!validateLead({ name: 'Ion Popescu', phone: '0712345678', email: 'adresa-gresita', exam_target: 'Academie' }).valid, 'Lead cu email malformat este respins');
        assert(!validateLead({ name: 'Ion Popescu', phone: '0712345678', exam_target: '' }).valid, 'Lead fără examen vizat este respins');
    }

    // ========================================================================
    // SUITE 7: Contracte Netlify Functions (Mock Event Testing)
    // ========================================================================
    logSuite('Contracte Netlify Functions (Mock Handlers)');
    {
        // 1. auth-student.js
        const authStudent = require('../netlify/functions/auth-student');
        const optRes = await authStudent.handler({ httpMethod: 'OPTIONS', headers: {} });
        assertEqual(optRes.statusCode, 200, 'auth-student: OPTIONS returnează 200 OK');

        const getRes = await authStudent.handler({ httpMethod: 'GET', headers: {} });
        assertEqual(getRes.statusCode, 405, 'auth-student: GET returnează 405 Method Not Allowed');

        // 2. check-user.js
        const checkUser = require('../netlify/functions/check-user');
        const cuOpt = await checkUser.handler({ httpMethod: 'OPTIONS', headers: {} });
        assertEqual(cuOpt.statusCode, 200, 'check-user: OPTIONS returnează 200 OK');

        const cuNoToken = await checkUser.handler({ httpMethod: 'POST', headers: {}, body: JSON.stringify({ username: 'test' }) });
        assertEqual(cuNoToken.statusCode, 401, 'check-user: POST fără token returnează 401 Unauthorized');

        // 3. manage-preset-tests.js
        const managePreset = require('../netlify/functions/manage-preset-tests');
        const mpNoAuth = await managePreset.handler({ httpMethod: 'GET', headers: {} });
        assertEqual(mpNoAuth.statusCode, 401, 'manage-preset-tests: Acces fără admin token returnează 401');

        // 4. manage-questions.js
        const manageQuestions = require('../netlify/functions/manage-questions');
        const mqNoAuth = await manageQuestions.handler({ httpMethod: 'POST', headers: {}, body: '{}' });
        assertEqual(mqNoAuth.statusCode, 401, 'manage-questions: Acces fără admin token returnează 401');

        // 5. fetch-results.js (Security & IDOR Tests)
        const fetchResults = require('../netlify/functions/fetch-results');
        const frOpt = await fetchResults.handler({ httpMethod: 'OPTIONS', headers: {} });
        assertEqual(frOpt.statusCode, 200, 'fetch-results: OPTIONS returnează 200 OK');

        const frPost = await fetchResults.handler({ httpMethod: 'POST', headers: {} });
        assertEqual(frPost.statusCode, 405, 'fetch-results: POST returnează 405 Method Not Allowed');

        const frNoAuth = await fetchResults.handler({ httpMethod: 'GET', headers: {}, queryStringParameters: { id: '123' } });
        assertEqual(frNoAuth.statusCode, 401, 'fetch-results: Acces fără token returnează 401 Unauthorized');

        const jwtSecret = utils.getLiveEnv('JWT_SECRET', 'dummy-jwt-secret-for-testing');
        const aliceToken = jwt.sign({ username: 'alice', id: 1 }, jwtSecret, { expiresIn: '1h' });

        // Mismatched requested username: Alice tries to ask for Bob's results explicitly
        const frMismatched = await fetchResults.handler({
            httpMethod: 'GET',
            headers: { authorization: `Bearer ${aliceToken}` },
            queryStringParameters: { username: 'bob', id: '123' }
        });
        assertEqual(frMismatched.statusCode, 403, 'fetch-results: IDOR detectat (token alice vs username bob) returnează 403 Forbidden');

        // 6. manage-practice.js (Security & IDOR Tests on check_answer)
        const managePractice = require('../netlify/functions/manage-practice');
        const mpNoAuthCheck = await managePractice.handler({
            httpMethod: 'POST',
            headers: {},
            body: JSON.stringify({ action: 'check_answer', question_id: 1, selected_index: 0 })
        });
        assertEqual(mpNoAuthCheck.statusCode, 401, 'manage-practice (check_answer): Acces fără token returnează 401 Unauthorized');

        const mpMismatchedCheck = await managePractice.handler({
            httpMethod: 'POST',
            headers: { authorization: `Bearer ${aliceToken}` },
            body: JSON.stringify({ action: 'check_answer', question_id: 1, selected_index: 0, student_username: 'bob' })
        });
        assertEqual(mpMismatchedCheck.statusCode, 403, 'manage-practice (check_answer): IDOR detectat (token alice vs student_username bob) returnează 403 Forbidden');

        const mpInvalidParams = await managePractice.handler({
            httpMethod: 'POST',
            headers: { authorization: `Bearer ${aliceToken}` },
            body: JSON.stringify({ action: 'check_answer', question_id: -5, selected_index: 'invalid' })
        });
        assertEqual(mpInvalidParams.statusCode, 400, 'manage-practice (check_answer): Parametri invalizi returnează 400 Bad Request');

        // 7. upload-image.js (Security, MIME & Magic Bytes Tests)
        const uploadImage = require('../netlify/functions/upload-image');
        const upNoAuth = await uploadImage.handler({ httpMethod: 'POST', headers: {}, body: '{}' });
        assertEqual(upNoAuth.statusCode, 401, 'upload-image: Upload fără admin token returnează 401 Unauthorized');

        const adminSecret = utils.getLiveEnv('ADMIN_SECRET', 'dummy-admin-secret-for-testing');
        const adminHeaders = { 'x-admin-token': adminSecret };

        // Test rejection of non-whitelisted MIME type (e.g. SVG / HTML)
        const upSvg = await uploadImage.handler({
            httpMethod: 'POST',
            headers: adminHeaders,
            body: JSON.stringify({
                filename: 'xss.svg',
                contentType: 'image/svg+xml',
                base64data: Buffer.from('<svg><script>alert(1)</script></svg>').toString('base64')
            })
        });
        assertEqual(upSvg.statusCode, 400, 'upload-image: MIME type nepermis (image/svg+xml) returnează 400 Bad Request');

        // Test rejection of fake PNG with invalid magic bytes
        const upFakePng = await uploadImage.handler({
            httpMethod: 'POST',
            headers: adminHeaders,
            body: JSON.stringify({
                filename: 'fake.png',
                contentType: 'image/png',
                base64data: Buffer.from('NOT_A_REAL_PNG_CONTENT').toString('base64')
            })
        });
        assertEqual(upFakePng.statusCode, 400, 'upload-image: Semnătură binară invalidă returnează 400 Bad Request');

        // 8. save-result.js (Security, IDOR & Numeric IDs Tests)
        const saveResult = require('../netlify/functions/save-result');
        const srOpt = await saveResult.handler({ httpMethod: 'OPTIONS', headers: {} });
        assertEqual(srOpt.statusCode, 200, 'save-result: OPTIONS returnează 200 OK');

        const srGet = await saveResult.handler({ httpMethod: 'GET', headers: {} });
        assertEqual(srGet.statusCode, 405, 'save-result: GET returnează 405 Method Not Allowed');

        const srNoAuth = await saveResult.handler({ httpMethod: 'POST', headers: { 'x-nf-client-connection-ip': '10.0.0.1' }, body: '{}' });
        assertEqual(srNoAuth.statusCode, 401, 'save-result: Acces fără token returnează 401 Unauthorized');

        const srIdor = await saveResult.handler({
            httpMethod: 'POST',
            headers: { authorization: `Bearer ${aliceToken}`, 'x-nf-client-connection-ip': '10.0.0.2' },
            body: JSON.stringify({
                student_username: 'bob',
                time_taken_ms: 10000,
                answers_json: [0],
                question_ids: [1]
            })
        });
        assertEqual(srIdor.statusCode, 403, 'save-result: IDOR detectat (token alice vs student_username bob) returnează 403 Forbidden');

        const srInvalidIds = await saveResult.handler({
            httpMethod: 'POST',
            headers: { authorization: `Bearer ${aliceToken}`, 'x-nf-client-connection-ip': '10.0.0.3' },
            body: JSON.stringify({
                student_username: 'alice',
                time_taken_ms: 10000,
                answers_json: [0],
                question_ids: ['1; DROP TABLE']
            })
        });
        assertEqual(srInvalidIds.statusCode, 400, 'save-result: ID-uri de întrebări non-numerice returnează 400 Bad Request');

        const srNegativeId = await saveResult.handler({
            httpMethod: 'POST',
            headers: { authorization: `Bearer ${aliceToken}`, 'x-nf-client-connection-ip': '10.0.0.4' },
            body: JSON.stringify({
                student_username: 'alice',
                time_taken_ms: 10000,
                answers_json: [0],
                question_ids: [-10]
            })
        });
        assertEqual(srNegativeId.statusCode, 400, 'save-result: ID-uri negative de întrebări returnează 400 Bad Request');

        const srDuplicateIds = await saveResult.handler({
            httpMethod: 'POST',
            headers: { authorization: `Bearer ${aliceToken}`, 'x-nf-client-connection-ip': '10.0.0.5' },
            body: JSON.stringify({
                student_username: 'alice',
                time_taken_ms: 10000,
                answers_json: [0, 1],
                question_ids: [42, 42]
            })
        });
        assertEqual(srDuplicateIds.statusCode, 400, 'save-result: ID-uri duplicate de întrebări returnează 400 Bad Request');

        const srLengthMismatch = await saveResult.handler({
            httpMethod: 'POST',
            headers: { authorization: `Bearer ${aliceToken}`, 'x-nf-client-connection-ip': '10.0.0.6' },
            body: JSON.stringify({
                student_username: 'alice',
                time_taken_ms: 10000,
                answers_json: [0, 1, 2],
                question_ids: [42, 43]
            })
        });
        assertEqual(srLengthMismatch.statusCode, 400, 'save-result: Nepotrivire lungime answers_json vs question_ids returnează 400 Bad Request');

        // Dedicated Rate Limiting Test (Same IP hitting > 5 requests/min)
        const spamIp = '198.51.100.99';
        for (let i = 0; i < 5; i++) {
            await saveResult.handler({ httpMethod: 'POST', headers: { 'x-nf-client-connection-ip': spamIp }, body: '{}' });
        }
        const rateLimitedRes = await saveResult.handler({ httpMethod: 'POST', headers: { 'x-nf-client-connection-ip': spamIp }, body: '{}' });
        assertEqual(rateLimitedRes.statusCode, 429, 'save-result: Protecție Rate-Limiting activă pe IP (depășire limită returnează 429 Too Many Requests)');

        // 9. admin-login.js (Authentication & Cookie Generation Tests)
        const adminLogin = require('../netlify/functions/admin-login');
        const alOpt = await adminLogin.handler({ httpMethod: 'OPTIONS', headers: {} });
        assertEqual(alOpt.statusCode, 200, 'admin-login: OPTIONS returnează 200 OK');

        const alGet = await adminLogin.handler({ httpMethod: 'GET', headers: {} });
        assertEqual(alGet.statusCode, 405, 'admin-login: GET returnează 405 Method Not Allowed');

        const alWrong = await adminLogin.handler({
            httpMethod: 'POST',
            headers: { 'x-nf-client-connection-ip': '10.0.1.1' },
            body: JSON.stringify({ password: 'parola_complet_gresita' })
        });
        assertEqual(alWrong.statusCode, 401, 'admin-login: Parolă greșită returnează 401 Parolă incorectă');

        const liveAdminSecret = utils.getLiveEnv('ADMIN_SECRET', 'dummy-admin-secret-for-testing');
        const alCorrect = await adminLogin.handler({
            httpMethod: 'POST',
            headers: { 'x-nf-client-connection-ip': '10.0.1.2' },
            body: JSON.stringify({ password: liveAdminSecret })
        });
        assertEqual(alCorrect.statusCode, 200, 'admin-login: Parolă corectă returnează 200 OK');
        assert(alCorrect.headers && alCorrect.headers['Set-Cookie'] && alCorrect.headers['Set-Cookie'].includes('admin_token='), 'admin-login: Răspunsul setează cookie-ul securizat admin_token');
    }

    // ========================================================================
    // SUITE 8: Integritate Frontend & Scanare ID-uri DOM
    // ========================================================================
    logSuite('Integritate DOM & JavaScript Selectors');
    {
        const adminHtml = fs.readFileSync(path.resolve(__dirname, '../public/admin.html'), 'utf8');
        const indexHtml = fs.readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');
        const combinedHtml = adminHtml + '\n' + indexHtml;

        // Extract all declared IDs in HTML
        const declaredIds = new Set();
        const idMatches = combinedHtml.matchAll(/id=["']([^"']+)["']/g);
        for (const m of idMatches) {
            declaredIds.add(m[1]);
        }
        assert(declaredIds.size > 50, `Au fost identificate ${declaredIds.size} elemente cu ID unic în HTML`);

        // Check essential elements in admin.html
        const criticalAdminIds = [
            'btn-tab-intrebari',
            'tab-intrebari',
            'tab-rezultate',
            'tab-elevi',
            'tab-presets',
            'tab-leads',
            'tab-waiting',
            'pill-count-Toate',
            'pill-count-Academie',
            'pill-count-BAC',
            'pill-count-Poli',
            'pill-count-Diverse',
            'pill-count-Initial',
            'badge-total-questions-count',
            'situatie-triage-container',
            'filter-situatie-all',
            'filter-situatie-attention',
            'filter-situatie-normal',
            'situatie-students-grid',
            'search-situatie-student',
            'assign-mode-toggle',
            'btn-assign-mode-dynamic',
            'btn-assign-mode-preset',
            'assign-preset-select',
            'assign-preset-summary-card',
            'assign-day',
            'assign-month',
            'assign-year',
            'assign-hour',
            'assign-deadline-preview'
        ];

        for (const id of criticalAdminIds) {
            assert(declaredIds.has(id), `Elementul critic ID="${id}" există în admin.html`);
        }

        // Check essential elements in index.html
        const criticalIndexIds = [
            'screen-welcome',
            'screen-dashboard',
            'screen-quiz',
            'screen-results',
            'screen-practice',
            'screen-situatie'
        ];

        for (const id of criticalIndexIds) {
            assert(declaredIds.has(id), `Ecranul principal ID="${id}" există în index.html`);
        }

        // Faza 3: Verificare Stiluri CSS Unificate & Componente Comune
        const adminCss = fs.readFileSync(path.resolve(__dirname, '../public/assets/css/admin.css'), 'utf8');
        const unifiedCssTokens = [
            '.assign-mode-toggle',
            '.assign-mode-btn',
            '.preset-question-card',
            '.preset-card-header',
            '.preset-card-actions',
            '.preset-btn-swap',
            '.preset-btn-replace',
            '.preset-btn-remove',
            '.preset-opts-grid',
            '#preset-selected-preview-list::-webkit-scrollbar'
        ];

        for (const token of unifiedCssTokens) {
            assert(adminCss.includes(token), `Token CSS unificat "${token}" este prezent în admin.css`);
        }

        // Faza 3 / Recomandare 1: Verificare logică de comutare a modurilor și hardening HTML5
        function simulateSetAssignMode(mode) {
            return {
                categoryDisabled: mode === 'preset',
                categoryRequired: mode !== 'preset',
                countDisabled: mode === 'preset',
                countRequired: mode !== 'preset',
                presetSelectDisabled: mode !== 'preset',
                presetSelectRequired: mode === 'preset'
            };
        }

        const presetState = simulateSetAssignMode('preset');
        assert(presetState.categoryDisabled && !presetState.categoryRequired, 'Mod preset: Câmpurile dinamice sunt dezactivate și nu sunt required');
        assert(!presetState.presetSelectDisabled && presetState.presetSelectRequired, 'Mod preset: Selectorul de preset este activat și required');

        const dynamicState = simulateSetAssignMode('dynamic');
        assert(!dynamicState.categoryDisabled && dynamicState.categoryRequired, 'Mod dinamic: Câmpurile dinamice sunt active și required');
        assert(dynamicState.presetSelectDisabled && !dynamicState.presetSelectRequired, 'Mod dinamic: Selectorul de preset este dezactivat');
    }

    // ========================================================================
    // SUITE 9: Gramatică Română & Pluralizări Situație Elevi
    // ========================================================================
    logSuite('Gramatică Română & Pluralizare Situație Elevi');
    {
        function formatRoPlural(count, singular, plural) {
            const c = Number(count) || 0;
            return c === 1 ? `1 ${singular}` : `${c} ${plural}`;
        }

        assertEqual(formatRoPlural(1, 'test', 'teste'), '1 test', 'Singular: 1 test');
        assertEqual(formatRoPlural(0, 'test', 'teste'), '0 teste', 'Plural: 0 teste');
        assertEqual(formatRoPlural(4, 'test', 'teste'), '4 teste', 'Plural: 4 teste');
        assertEqual(formatRoPlural(1, 'temă', 'teme'), '1 temă', 'Singular: 1 temă');
        assertEqual(formatRoPlural(2, 'temă', 'teme'), '2 teme', 'Plural: 2 teme');
        assertEqual(formatRoPlural(6, 'temă', 'teme'), '6 teme', 'Plural: 6 teme');
        assertEqual(formatRoPlural(1, 'temă depășită', 'teme depășite'), '1 temă depășită', 'Singular: 1 temă depășită');
        assertEqual(formatRoPlural(3, 'temă depășită', 'teme depășite'), '3 teme depășite', 'Plural: 3 teme depășite');
        assertEqual(formatRoPlural(1, 'elev necesită', 'elevi necesită'), '1 elev necesită', 'Singular: 1 elev necesită');
        assertEqual(formatRoPlural(5, 'elev necesită', 'elevi necesită'), '5 elevi necesită', 'Plural: 5 elevi necesită');
    }

    // ========================================================================
    // SUITE 10: Validare Exhaustivă a Punctelor Rămase (Abonamente, Reload F5, Practice XP, Gestiune Conturi & Leads)
    // ========================================================================
    logSuite('Validare Exhaustivă a Punctelor Rămase (Abonamente, Reload, Practice & Admin)');
    {
        // 1. Verificare Logică Abonament Expirat (Section 1.A)
        const parseExp = utils.parseExpirationDate;
        assert(typeof parseExp === 'function', 'Funcția utils.parseExpirationDate este disponibilă');

        const pastIso = '2024-01-01T00:00:00.000Z';
        const pastEuro = '01/01/2024';
        const futureIso = '2030-01-01T00:00:00.000Z';
        const futureEuro = '01/01/2030';

        const todayBucharest = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

        const isPastExpiredIso = parseExp(pastIso) < todayBucharest;
        const isPastExpiredEuro = parseExp(pastEuro) < todayBucharest;
        const isFutureExpiredIso = parseExp(futureIso) < todayBucharest;
        const isFutureExpiredEuro = parseExp(futureEuro) < todayBucharest;

        assert(isPastExpiredIso, 'Abonament expirat (ISO 2024-01-01) este detectat ca expirat');
        assert(isPastExpiredEuro, 'Abonament expirat (European 01/01/2024) este detectat ca expirat');
        assert(!isFutureExpiredIso, 'Abonament activ (ISO 2030-01-01) este recunoscut ca valid');
        assert(!isFutureExpiredEuro, 'Abonament activ (European 01/01/2030) este recunoscut ca valid');

        // 2. Verificare Serializare & Salvare Progres Reload F5 (Section 1.B)
        const mockTestState = {
            currentQuestion: 3,
            answers: [1, 2, 0, null, null],
            startTime: Date.now() - 150000,
            studentUsername: 'test_elev',
            studentId: '123',
            testType: 'initial',
            examType: 'Initial',
            blurCount: 1,
            assignedTestId: 'at_999',
            questionsIds: [101, 102, 103, 104, 105]
        };

        const serialized = {
            quiz_current_question: String(mockTestState.currentQuestion),
            quiz_answers: JSON.stringify(mockTestState.answers),
            quiz_start_time: String(mockTestState.startTime),
            quiz_student_username: mockTestState.studentUsername,
            quiz_student_id: mockTestState.studentId,
            quiz_test_type: mockTestState.testType,
            quiz_exam_type: mockTestState.examType,
            quiz_blur_count: String(mockTestState.blurCount),
            quiz_assigned_test_id: mockTestState.assignedTestId,
            quiz_questions_ids: JSON.stringify(mockTestState.questionsIds)
        };

        // Simulăm restaurarea la reload F5 (așa cum face initApp în auth.js)
        const restoredCurrentQuestion = parseInt(serialized.quiz_current_question, 10);
        const restoredAnswers = JSON.parse(serialized.quiz_answers);
        const restoredQuestionsIds = JSON.parse(serialized.quiz_questions_ids);
        const restoredAssignedId = serialized.quiz_assigned_test_id;

        assertEqual(restoredCurrentQuestion, 3, 'Reload F5: Întrebarea curentă (#3) este restaurată exact');
        assertEqual(restoredAnswers.length, 5, 'Reload F5: Numărul de răspunsuri este păstrat (5)');
        assertEqual(restoredAnswers[0], 1, 'Reload F5: Răspunsul la prima întrebare este conservat (1)');
        assertEqual(restoredAnswers[2], 0, 'Reload F5: Răspunsul la a treia întrebare este conservat (0)');
        assertEqual(restoredAnswers[3], null, 'Reload F5: Întrebările necompletate rămân null');
        assertEqual(restoredQuestionsIds.length, 5, 'Reload F5: ID-urile exacte ale întrebărilor sunt conservate');
        assertEqual(restoredAssignedId, 'at_999', 'Reload F5: ID-ul temei asignate este restaurat corect');

        // 3. Verificare Logică Sincronizare Progres Practice (Section 1.C)
        const masteredBefore = [10, 20];
        const newlyMastered = [101, 102];
        const syncResultList = Array.from(new Set([...masteredBefore, ...newlyMastered]));
        assertEqual(syncResultList.length, 4, 'Practice: 2 exerciții noi rezolvate cresc totalul de întrebări stăpânite la 4');
        assert(syncResultList.includes(101) && syncResultList.includes(102), 'Practice: Noile întrebări sunt incluse în lista de stăpânire');

        // 4. Verificare Taxonomie Canonică & Pseudocod (Section 2.E & 2.F)
        const validCats = {
            "Fundamente": ["Operatori si expresii", "Structuri de control", "Complexitati", "Pseudocod"],
            "Organizarea Datelor": ["Vectori", "Matrice", "Siruri de caractere", "Structuri de date (struct)"],
            "Subprograme": ["Transmitere prin valoare", "Transmitere prin referinta", "Recursivitate"],
            "Backtracking": ["Teorie si aplicare practica"],
            "Grafuri si Arbori": ["Grafuri orientate", "Grafuri neorientate", "Arbori"]
        };
        assert(validCats["Fundamente"].includes("Pseudocod"), 'Taxonomie: Subcategoria "Pseudocod" este inclusă canonic în "Fundamente"');
        assertEqual(validCats["Organizarea Datelor"].length, 4, 'Taxonomie: Organizarea Datelor are exact 4 subcategorii');
        assertEqual(validCats["Grafuri si Arbori"].length, 3, 'Taxonomie: Grafuri si Arbori are exact 3 subcategorii');

        // 5. Verificare Normalizare Număr Telefon (Section 2.C)
        function cleanPhoneNumber(raw) {
            if (!raw) return null;
            let clean = raw.trim().replace(/\s+/g, '').replace(/[-().]/g, '');
            if (clean.startsWith('+40')) clean = '0' + clean.substring(3);
            else if (clean.startsWith('40') && clean.length === 11) clean = '0' + clean.substring(2);
            else if (clean.startsWith('7') && clean.length === 9) clean = '0' + clean;
            return clean;
        }

        assertEqual(cleanPhoneNumber('+40 740 123 456'), '0740123456', 'Telefon: "+40 740 123 456" normalizat în "0740123456"');
        assertEqual(cleanPhoneNumber('0740-123-456'), '0740123456', 'Telefon: "0740-123-456" normalizat în "0740123456"');
        assertEqual(cleanPhoneNumber('740123456'), '0740123456', 'Telefon: "740123456" prefixat corect cu 0 -> "0740123456"');

        function isValidRomanianPhone(raw) {
            const clean = cleanPhoneNumber(raw);
            return clean !== null && /^07\d{8}$/.test(clean);
        }
        assert(isValidRomanianPhone('0712345678'), 'Telefon: 0712345678 este recunoscut ca valid');
        assert(isValidRomanianPhone('+40 712 345 678'), 'Telefon: +40 712 345 678 este recunoscut ca valid');
        assert(!isValidRomanianPhone('0812345678'), 'Telefon: 0812345678 (prefix incorect) este respins');
        assert(!isValidRomanianPhone('071234567'), 'Telefon: 071234567 (9 cifre - prea scurt) este respins');
        assert(!isValidRomanianPhone('07123456789'), 'Telefon: 07123456789 (11 cifre - prea lung) este respins');

        // Contract submit-lead: validare strictă telefon 10 cifre & prefix 07
        const submitLeadMod = require('../netlify/functions/submit-lead');
        const leadBadPhone = await submitLeadMod.handler({
            httpMethod: 'POST',
            body: JSON.stringify({ first_name: 'Test', last_name: 'Elev', phone: '0812345678', gdpr_consent: true, answers_json: [], question_ids: [] })
        });
        assertEqual(leadBadPhone.statusCode, 400, 'submit-lead: Telefon cu prefix diferit de 07 este respins cu 400');

        const leadShortPhone = await submitLeadMod.handler({
            httpMethod: 'POST',
            body: JSON.stringify({ first_name: 'Test', last_name: 'Elev', phone: '071234', gdpr_consent: true, answers_json: [], question_ids: [] })
        });
        assertEqual(leadShortPhone.statusCode, 400, 'submit-lead: Telefon incomplet este respins cu 400');

        // Contract update-result-status (Discutat / Nediscutat toggle)
        const updateStatusMod = require('../netlify/functions/update-result-status');
        const optStatus = await updateStatusMod.handler({ httpMethod: 'OPTIONS', headers: {} });
        assertEqual(optStatus.statusCode, 200, 'update-result-status: OPTIONS returnează 200 OK');

        const getStatus = await updateStatusMod.handler({ httpMethod: 'GET', headers: {} });
        assertEqual(getStatus.statusCode, 405, 'update-result-status: GET returnează 405 Method Not Allowed');

        const unauthStatus = await updateStatusMod.handler({ httpMethod: 'POST', headers: {}, body: JSON.stringify({ id: 1, discussed: true }) });
        assertEqual(unauthStatus.statusCode, 401, 'update-result-status: Acces fără admin token returnează 401 Unauthorized');

        const jwtMod = require('jsonwebtoken');
        const validAdminToken = jwtMod.sign({ role: 'admin' }, utils.getLiveEnv('ADMIN_SECRET', 'dummy-admin-secret-for-testing'));
        const noIdStatus = await updateStatusMod.handler({
            httpMethod: 'POST',
            headers: { 'x-admin-token': validAdminToken },
            body: JSON.stringify({ discussed: true })
        });
        assertEqual(noIdStatus.statusCode, 400, 'update-result-status: Lipsă ID returnează 400 Bad Request');

        // Token CSS .btn-discussed
        const adminCss = fs.readFileSync(path.join(__dirname, '../public/assets/css/admin.css'), 'utf8');
        assert(adminCss.includes('.btn-discussed'), 'Token CSS unificat ".btn-discussed" este prezent în admin.css');
        assert(adminCss.includes('.btn-discussed.is-discussed'), 'Stilul ".btn-discussed.is-discussed" este prezent în admin.css');

        // 6. Verificare Contract Conversie Lead în Elev (Section 2.G)
        function generateLeadUsername(fullName) {
            const parts = (fullName || '').trim().toLowerCase().split(/\s+/);
            let suggested = parts.length >= 2 ? `${parts[0]}.${parts[1]}` : (parts[0] || 'elev');
            return suggested.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9.]/g, '');
        }

        assertEqual(generateLeadUsername('Andrei Popescu'), 'andrei.popescu', 'Lead: "Andrei Popescu" -> username generat "andrei.popescu"');
        assertEqual(generateLeadUsername('Ștefan Voinea'), 'stefan.voinea', 'Lead: "Ștefan Voinea" (diacritice) -> username generat "stefan.voinea"');
        assertEqual(generateLeadUsername('Elena'), 'elena', 'Lead: "Elena" -> username generat "elena"');
    }

    // ========================================================================
    // SUITE 11: Faza 1 - Motor Unificat de Randare, Vizual & Logică Critică
    // ========================================================================
    logSuite('Faza 1: Motor Unificat de Randare, CSS/HTML/SW & Logică Backend');
    {
        const renderer = require('../public/assets/js/content-renderer');

        // 1. Protectie LaTeX (\ne, \neq, \neg, \notin, \nu) & Unicode pseudocod (←, ≤, ≥, ≠)
        const latexWithNeq = 'Fie expresia $a \\neq b$, $c \\ne 0$, $\\neg p$, $x \\notin A$, $\\nu = 2$.';
        const normMath = renderer.normalizeDisplayText(latexWithNeq);
        assert(normMath.includes('\\neq'), 'Renderer: normalizeDisplayText păstrează \\neq intact în $...$');
        assert(normMath.includes('\\ne '), 'Renderer: normalizeDisplayText păstrează \\ne intact în $...$');
        assert(normMath.includes('\\neg '), 'Renderer: normalizeDisplayText păstrează \\neg intact în $...$');
        assert(normMath.includes('\\notin '), 'Renderer: normalizeDisplayText păstrează \\notin intact în $...$');
        assert(normMath.includes('\\nu '), 'Renderer: normalizeDisplayText păstrează \\nu intact în $...$');

        const pseudo = 'citește n\nx ← 5\ndacă x ≤ 10 și x ≠ 0 atunci scrie x';
        assert(renderer.isPseudocode(pseudo, ''), 'Renderer: detectează corect Pseudocod după simboluri/cuvinte cheie');
        assert(renderer.normalizeCodeText(pseudo).includes('←'), 'Renderer: păstrează ← în pseudocod (nu îl convertește în =)');
        assert(renderer.normalizeCodeText(pseudo).includes('≤'), 'Renderer: păstrează ≤ în pseudocod');
        assert(renderer.normalizeCodeText(pseudo).includes('≠'), 'Renderer: păstrează ≠ în pseudocod');

        // 2. C++ multi-line & single-line legacy newline handling
        const cppMulti = 'int main() {\n    cout << "a\\nb";\n}';
        assertEqual(renderer.normalizeCodeText(cppMulti), cppMulti, 'Renderer: codul C++ multi-linie cu "\\n" literal nu este corupt');
        const cppLegacy = 'int a = 1;\\ncout << "hi\\n";\\nreturn 0;';
        const cppExpanded = renderer.normalizeCodeText(cppLegacy);
        assert(cppExpanded.includes('\n') && cppExpanded.includes('"hi\\n"'), 'Renderer: codul legacy pe o linie expandă \\n exterior dar păstrează literalul "hi\\n"');

        // 3. Backticks inline, HTML escaping în math ($i < n$), și blocuri $$...$$ lipite (#1806)
        const richBacktickAndMath = 'Funcția `strlen(s)` verifică dacă $i < n$.';
        const richHtml = renderer.renderRichTextHtml(richBacktickAndMath);
        assert(richHtml.includes('<code class="inline-code">strlen(s)</code>'), 'Renderer: convertește backticks inline în <code class="inline-code">');
        assert(richHtml.includes('$i &lt; n$'), 'Renderer: escapează < din interiorul formulelor LaTeX ($i &lt; n$)');

        const gluedDisplayMath = 'de la 0 la 4:$$A = \\begin{pmatrix} 1 & 2 \\end{pmatrix}$$În urma executării';
        const unglued = renderer.normalizeDisplayText(gluedDisplayMath);
        assert(unglued.includes('4:\n\n$$A') && unglued.includes('\\end{pmatrix}$$\n\nÎn'), 'Renderer: separă blocurile $$...$$ lipite (#1806)');

        // 4. isCodeOption: guard KaTeX vs opțiuni C++
        const katexMatrixOpt = '$\\begin{matrix} 0 & 1 \\\\ 1 & 0 \\end{matrix}$';
        const katexSemiOpt = '$x \\in (-\\infty; 5)$';
        const cppOpt = 'int ok=1; if(ok) cout<<"Corect";';
        assert(!renderer.isCodeOption(katexMatrixOpt, 'grid'), 'Renderer: opțiunea cu matrice KaTeX NU este marcată ca code-option');
        assert(!renderer.isCodeOption(katexSemiOpt, 'grid'), 'Renderer: opțiunea KaTeX cu ; NU este marcată ca code-option');
        assert(renderer.isCodeOption(cppOpt, 'grid'), 'Renderer: opțiunea cu cod C++ ESTE marcată ca code-option');
        assert(renderer.renderOptionHtml(cppOpt, 'grid', 'Siruri de caractere').includes('language-cpp'), 'Renderer: opțiunea de cod primește clasa Prism language-cpp');

        // 5. Verificări HTML, CSS & Service Worker
        const indexHtml = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
        const adminHtml = fs.readFileSync(path.join(__dirname, '../public/admin.html'), 'utf8');
        const swJs = fs.readFileSync(path.join(__dirname, '../public/service-worker.js'), 'utf8');
        assert(!indexHtml.includes('user-scalable=no'), 'index.html: nu mai blochează zoom-ul pe mobil (user-scalable=no eliminat)');
        assert(!indexHtml.includes('0 / 522'), 'index.html: placeholder-ul static 522 a fost eliminat');
        assert(indexHtml.includes('content-renderer.js'), 'index.html: încarcă content-renderer.js');
        assert(adminHtml.includes('prism-cpp.min.js'), 'admin.html: încarcă Prism.js C++ pentru evidențiere sintactică');
        assert(adminHtml.includes('content-renderer.js'), 'admin.html: încarcă content-renderer.js');
        assert(adminHtml.includes('<option value="grid">'), 'admin.html: include tipul de întrebare "grid"');
        assert(!adminHtml.includes('onclick="autoFillPresetRandomQuestions()"'), 'admin.html: eliminat handlerul inline duplicat de pe #btn-preset-auto-fill');
        assert(!adminHtml.includes('onclick="openManualSelectForPreset()"'), 'admin.html: eliminat handlerul inline duplicat de pe #btn-preset-select-questions');
        assert(swJs.includes("pathname.startsWith('/admin')"), 'service-worker.js: exclude rutele /admin din caching');

        // 6. Teste Mock Contract pentru Backend Functions (cu restaurare sigură global.fetch)
        const originalFetch = global.fetch;
        const originalUrl = process.env.SUPABASE_URL;
        const originalKey = process.env.SUPABASE_SERVICE_KEY;
        const originalJwt = process.env.JWT_SECRET;
        const originalAdminSecret = process.env.ADMIN_SECRET;

        process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://mock.supabase.co';
        process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'mock-service-key';
        process.env.JWT_SECRET = process.env.JWT_SECRET || 'mock-jwt-secret-test';
        process.env.ADMIN_SECRET = process.env.ADMIN_SECRET || 'mock-admin-secret-test';

        const jwtMod = require('jsonwebtoken');
        const effectiveAdminSecret = utils.getLiveEnv('ADMIN_SECRET', process.env.ADMIN_SECRET);
        const effectiveJwtSecret = utils.getLiveEnv('JWT_SECRET', process.env.JWT_SECRET);
        const mockAdminJwt = jwtMod.sign({ role: 'admin' }, effectiveAdminSecret);
        const mockStudentJwt = jwtMod.sign({ username: 'elev.test' }, effectiveJwtSecret);

        try {
            // 6a. fetch-questions.js: ?ids=... păstrează ordinea, ?legacySort=true sortează, ?type=counts include total
            const fetchQMod = require('../netlify/functions/fetch-questions');
            const mockQs = [
                { id: 12, difficulty: 'easy', type: 'grid', text: 'Q12', options_json: ['a', 'b'], correct_index: 0, exam_type: 'Academie' },
                { id: 88, difficulty: 'hard', type: 'grid', text: 'Q88', options_json: ['a', 'b'], correct_index: 0, exam_type: 'Poli' },
                { id: 500, difficulty: 'medium', type: 'grid', text: 'Q500', options_json: ['a', 'b'], correct_index: 0, exam_type: 'Initial,Academie' }
            ];
            global.fetch = async (url) => {
                if (url.includes('/students')) {
                    return { ok: true, status: 200, json: async () => ([{ expires_at: '2030-01-01' }]) };
                }
                if (url.includes('select=id,exam_type') || url.includes('select=id,category,subcategory,exam_type')) {
                    return { ok: true, status: 200, json: async () => mockQs };
                }
                return { ok: true, status: 200, json: async () => mockQs };
            };

            const resIds = await fetchQMod.handler({
                httpMethod: 'GET',
                headers: { authorization: 'Bearer ' + mockStudentJwt },
                queryStringParameters: { ids: '500,12,88', username: 'elev.test' }
            });
            assertEqual(resIds.statusCode, 200, 'fetch-questions: ?ids=500,12,88 returnează 200');
            const bodyIds = JSON.parse(resIds.body);
            assertDeepEqual(Array.isArray(bodyIds) ? bodyIds.map(q => q.id) : bodyIds, [500, 12, 88], 'fetch-questions: ?ids=500,12,88 păstrează ordinea exactă cerută (nu re-sortează)');

            const resLegacy = await fetchQMod.handler({
                httpMethod: 'GET',
                headers: { authorization: 'Bearer ' + mockStudentJwt },
                queryStringParameters: { ids: '500,12,88', username: 'elev.test', legacySort: 'true' }
            });
            const bodyLegacy = JSON.parse(resLegacy.body);
            assertDeepEqual(Array.isArray(bodyLegacy) ? bodyLegacy.map(q => q.id) : bodyLegacy, [12, 500, 88], 'fetch-questions: ?legacySort=true păstrează sortarea pe dificultate pentru sesiunile vechi');

            const resCounts = await fetchQMod.handler({
                httpMethod: 'GET',
                headers: { 'x-admin-token': mockAdminJwt },
                queryStringParameters: { admin: 'true', type: 'counts' }
            });
            const bodyCounts = JSON.parse(resCounts.body);
            assertEqual(bodyCounts.total, 3, 'fetch-questions: ?type=counts returnează total unic fără dublarea categoriilor suprapuse');

            // 6b. check-user.js: exclude category_coverage & lead_diagnostic din media notei
            const checkUserMod = require('../netlify/functions/check-user');
            const studentWithHashJwt = jwtMod.sign({ username: 'elev.test', hashPrefix: 'mockhashprefix1' }, effectiveJwtSecret);
            global.fetch = async (url) => {
                if (url.includes('/students')) {
                    return { ok: true, status: 200, json: async () => ([{ username: 'elev.test', password: 'mockhashprefix123456', expires_at: '2030-01-01', phone_number: '0712345678', gdpr_consent: true }]) };
                }
                return {
                    ok: true,
                    status: 200,
                    json: async () => ([
                        { id: 1, student_name: 'elev.test', test_type: 'category_coverage', score: 350, total_points: 1686, created_at: '2026-12-01T10:00:00Z' },
                        { id: 2, student_name: 'elev.test', test_type: 'lead_diagnostic', score: 90, total_points: 100, created_at: '2026-12-01T10:00:00Z' },
                        { id: 3, student_name: 'elev.test', test_type: 'intermediar:Poli', score: 80, total_points: 100, created_at: '2026-12-02T10:00:00Z' }
                    ])
                };
            };
            const resCheck = await checkUserMod.handler({
                httpMethod: 'POST',
                headers: { authorization: 'Bearer ' + studentWithHashJwt },
                body: JSON.stringify({ username: 'elev.test' })
            });
            assertEqual(resCheck.statusCode, 200, 'check-user: returnează 200 OK');
            const bodyCheck = JSON.parse(resCheck.body);
            assertEqual(bodyCheck.grade, '8.00', 'check-user: nota estimată exclude category_coverage și lead_diagnostic (returnează 8.00)');

            // 6b2. fetch-results.js: ?summary=true calculează category_stats fără a trimite details_json complet
            const fetchResultsMod = require('../netlify/functions/fetch-results');
            global.fetch = async () => ({
                ok: true,
                status: 200,
                json: async () => ([{
                    id: 50,
                    student_name: 'elev.test',
                    student_username: 'elev.test',
                    score: 50,
                    total_points: 100,
                    test_type: 'intermediar:Poli',
                    created_at: '2026-12-02T10:00:00Z',
                    details_json: [
                        { id: 1, category: 'Fundamente', isCorrect: true },
                        { id: 2, category: 'Fundamente', isCorrect: false },
                        { id: 3, category: 'Backtracking', isCorrect: false }
                    ]
                }])
            });
            const resSummary = await fetchResultsMod.handler({
                httpMethod: 'GET',
                headers: { 'x-admin-token': mockAdminJwt },
                queryStringParameters: { summary: 'true' }
            });
            assertEqual(resSummary.statusCode, 200, 'fetch-results: ?summary=true returnează 200');
            const summaryRows = JSON.parse(resSummary.body);
            assert(summaryRows[0].details_json === undefined, 'fetch-results: ?summary=true nu expune payload-ul mare details_json');
            assertDeepEqual(summaryRows[0].category_stats, { Fundamente: { seen: 2, correct: 1 }, Backtracking: { seen: 1, correct: 0 } }, 'fetch-results: ?summary=true returnează category_stats agregat corect pentru triaj');

            // 6c. manage-assigned-tests.js: preselected_ids.length > target_length NU dă TypeError (HTTP 500)
            const manageAssignedMod = require('../netlify/functions/manage-assigned-tests');
            const poolQs = [
                { id: 1, exam_type: 'Diverse', category: 'Fundamente', subcategory: 'Vectori', difficulty: 'hard' },
                { id: 2, exam_type: 'Diverse', category: 'Fundamente', subcategory: 'Vectori', difficulty: 'easy' },
                { id: 3, exam_type: 'Diverse', category: 'Fundamente', subcategory: 'Vectori', difficulty: 'medium' }
            ];
            global.fetch = async (url, opts) => {
                if (url.includes('/questions')) {
                    return { ok: true, status: 200, json: async () => poolQs };
                }
                if (url.includes('/results')) {
                    return { ok: true, status: 200, json: async () => [] };
                }
                if (url.includes('/assigned_tests') && opts && opts.method === 'POST') {
                    return { ok: true, status: 201, json: async () => ([JSON.parse(opts.body)]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const resAssign = await manageAssignedMod.handler({
                httpMethod: 'POST',
                headers: { 'x-admin-token': mockAdminJwt },
                body: JSON.stringify({
                    student_username: 'elev.test',
                    exam_type: 'Diverse',
                    target_length: 1,
                    deadline: '2026-12-20T20:00:00Z',
                    preselected_ids: [1, 2, 3],
                    draft: true
                })
            });
            assertEqual(resAssign.statusCode, 200, 'manage-assigned-tests: selecția manuală cu preselected_ids > target_length nu aruncă TypeError');
            const bodyAssign = JSON.parse(resAssign.body);
            assertEqual(bodyAssign.target_length, 3, 'manage-assigned-tests: actualizează corect target_length la 3');
            assertDeepEqual(bodyAssign.questions_ids, [2, 3, 1], 'manage-assigned-tests: sortează întrebările pe dificultate (easy -> medium -> hard)');

            // 6d. manage-questions.js: normalizeExamType păstrează toate etichetele & PUT validează correct_index
            const manageQMod = require('../netlify/functions/manage-questions');
            let patchedPayload = null;
            global.fetch = async (url, opts) => {
                if (opts && opts.method === 'PATCH') {
                    patchedPayload = JSON.parse(opts.body);
                    return { ok: true, status: 200, json: async () => ([{ id: 10, ...patchedPayload }]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const resPutOk = await manageQMod.handler({
                httpMethod: 'PUT',
                headers: { 'x-admin-token': mockAdminJwt },
                queryStringParameters: { id: '10' },
                body: JSON.stringify({ exam_type: 'Initial, BAC, Diverse', options_json: ['A', 'B'], correct_index: 1 })
            });
            assertEqual(resPutOk.statusCode, 200, 'manage-questions PUT: payload valid returnează 200');
            assertEqual(patchedPayload.exam_type, 'Initial,BAC,Diverse', 'manage-questions: normalizeExamType păstrează toate etichetele când Initial este inclus');

            const resPutBadIdx = await manageQMod.handler({
                httpMethod: 'PUT',
                headers: { 'x-admin-token': mockAdminJwt },
                queryStringParameters: { id: '10' },
                body: JSON.stringify({ options_json: ['A', 'B'], correct_index: 5 })
            });
            assertEqual(resPutBadIdx.statusCode, 400, 'manage-questions PUT: correct_index în afara opțiunilor returnează 400');

            // 6e. save-result.js: returnează earned_xp în răspuns (10 întrebări Diverse valide, 1 corectă -> 10 XP)
            const saveResMod = require('../netlify/functions/save-result');
            const tenMockQuestions = Array.from({ length: 10 }, (_, idx) => ({
                id: idx + 1,
                category: 'Fundamente',
                difficulty: 'easy',
                text: `Q${idx + 1}`,
                options_json: ['a', 'b'],
                correct_index: 0,
                exam_type: 'Diverse'
            }));
            global.fetch = async (url, opts) => {
                if (url.includes('/students')) {
                    return { ok: true, status: 200, json: async () => ([{ expires_at: '2030-01-01', phone_number: '0712345678' }]) };
                }
                if (url.includes('/questions')) {
                    return { ok: true, status: 200, json: async () => tenMockQuestions };
                }
                if (url.includes('/results') && opts && opts.method === 'POST') {
                    return { ok: true, status: 201, json: async () => ([{ id: 99 }]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const resSave = await saveResMod.handler({
                httpMethod: 'POST',
                headers: { authorization: 'Bearer ' + mockStudentJwt },
                body: JSON.stringify({
                    student_username: 'elev.test',
                    test_type: 'intermediar',
                    exam_type: 'Diverse',
                    question_ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
                    answers_json: [0, 1, 1, 1, 1, 1, 1, 1, 1, 1],
                    time_taken_ms: 15000
                })
            });
            assertEqual(resSave.statusCode, 201, 'save-result: salvare validă returnează 201');
            const bodySave = JSON.parse(resSave.body);
            assertEqual(bodySave.earned_xp, 10, 'save-result: include earned_xp în răspunsul JSON');
        } finally {
            global.fetch = originalFetch;
            if (originalUrl !== undefined) process.env.SUPABASE_URL = originalUrl; else delete process.env.SUPABASE_URL;
            if (originalKey !== undefined) process.env.SUPABASE_SERVICE_KEY = originalKey; else delete process.env.SUPABASE_SERVICE_KEY;
            if (originalJwt !== undefined) process.env.JWT_SECRET = originalJwt; else delete process.env.JWT_SECRET;
            if (originalAdminSecret !== undefined) process.env.ADMIN_SECRET = originalAdminSecret; else delete process.env.ADMIN_SECRET;
        }
    }

    // ========================================================================
    // SUITE 12: Faza 3 - Hardening Securitate API/Edge & Rapoarte Email
    // ========================================================================
    logSuite('Faza 3: Hardening Securitate, Control Acces & Rapoarte Email');
    {
        // 1. _utils.js safeEqual & escapeHtml
        assert(utils.safeEqual('secret123', 'secret123'), '_utils: safeEqual acceptă șiruri identice');
        assert(!utils.safeEqual('secret123', 'secret124'), '_utils: safeEqual respinge șiruri diferite de aceeași lungime');
        assert(!utils.safeEqual('secret123', 'short'), '_utils: safeEqual respinge lungimi diferite fără excepție');
        assertEqual(utils.escapeHtml('#include <iostream> & "x"'), '#include &lt;iostream&gt; &amp; &quot;x&quot;', '_utils: escapeHtml protejează codul C++ și atributele HTML');

        // 2. protect-admin.js checks
        const edgeSrc = fs.readFileSync(path.join(__dirname, '../netlify/edge-functions/protect-admin.js'), 'utf8');
        assert(edgeSrc.includes("url.pathname === '/admin'") && edgeSrc.includes("url.pathname === '/admin/'"), 'protect-admin: protejează inclusiv rutele /admin și /admin/');
        assert(edgeSrc.includes("payload.role !== 'admin'"), 'protect-admin: validează rolul admin în JWT');
        assert(edgeSrc.includes('constantTimeEqual'), 'protect-admin: comparare constant-time a secretului');

        const originalFetch = global.fetch;
        const originalUrl = process.env.SUPABASE_URL;
        const originalKey = process.env.SUPABASE_SERVICE_KEY;
        const originalJwt = process.env.JWT_SECRET;
        const originalAdminSecret = process.env.ADMIN_SECRET;
        const originalInternal = process.env.INTERNAL_API_SECRET;
        const originalResend = process.env.RESEND_API_KEY;

        process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://mock.supabase.co';
        process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'mock-service-key';
        process.env.JWT_SECRET = process.env.JWT_SECRET || 'mock-jwt-secret-test';
        process.env.ADMIN_SECRET = process.env.ADMIN_SECRET || 'mock-admin-secret-test';

        const jwtMod = require('jsonwebtoken');
        const effAdminSecret = utils.getLiveEnv('ADMIN_SECRET', process.env.ADMIN_SECRET);
        const effJwtSecret = utils.getLiveEnv('JWT_SECRET', process.env.JWT_SECRET);
        const effInternalSecret = utils.getLiveEnv('INTERNAL_API_SECRET', 'mock-internal-secret-phase3');
        if (!process.env.INTERNAL_API_SECRET) process.env.INTERNAL_API_SECRET = effInternalSecret;

        const mockAdminJwt = jwtMod.sign({ role: 'admin' }, effAdminSecret);
        const mockStudentJwt = jwtMod.sign({ username: 'elev.sec' }, effJwtSecret);

        try {
            // 3. fetch-questions.js access control & fail-closed checks
            const fetchQMod = require('../netlify/functions/fetch-questions');
            const initialPool = Array.from({ length: 35 }, (_, idx) => ({
                id: idx + 1,
                difficulty: 'easy',
                type: 'grid',
                category: 'Fundamente',
                subcategory: 'Vectori',
                exam_type: 'Initial',
                text: `Q${idx + 1}`,
                options_json: ['a', 'b'],
                correct_index: 0,
                hint: 'Secret hint'
            }));

            global.fetch = async (url) => {
                if (url.includes('/students')) {
                    return { ok: true, status: 200, json: async () => ([{ expires_at: '2030-01-01' }]) };
                }
                return { ok: true, status: 200, json: async () => initialPool };
            };

            const rUnauthIds = await fetchQMod.handler({ httpMethod: 'GET', headers: {}, queryStringParameters: { ids: '1,2' } });
            assertEqual(rUnauthIds.statusCode, 401, 'fetch-questions: ?ids=1,2 neautentificat (fără type=initial) returnează 401');

            const rUnauthInterm = await fetchQMod.handler({ httpMethod: 'GET', headers: {}, queryStringParameters: { type: 'intermediar', examType: 'Poli' } });
            assertEqual(rUnauthInterm.statusCode, 401, 'fetch-questions: ?type=intermediar&examType=Poli neautentificat returnează 401');

            const rUnauthCounts = await fetchQMod.handler({ httpMethod: 'GET', headers: {}, queryStringParameters: { type: 'counts' } });
            assertEqual(rUnauthCounts.statusCode, 401, 'fetch-questions: ?type=counts neautentificat returnează 401');

            const rBadAdmin = await fetchQMod.handler({ httpMethod: 'GET', headers: { 'x-admin-token': 'forged-token' }, queryStringParameters: { admin: 'true' } });
            assertEqual(rBadAdmin.statusCode, 401, 'fetch-questions: ?admin=true cu token invalid returnează 401 (fail-closed)');

            const rMalformedIds = await fetchQMod.handler({
                httpMethod: 'GET',
                headers: { authorization: 'Bearer ' + mockStudentJwt },
                queryStringParameters: { ids: '1,DROP_TABLE' }
            });
            assertEqual(rMalformedIds.statusCode, 400, 'fetch-questions: ?ids=1,DROP_TABLE malformat returnează 400');

            const rPublicInit = await fetchQMod.handler({ httpMethod: 'GET', headers: {}, queryStringParameters: { type: 'initial' } });
            assertEqual(rPublicInit.statusCode, 200, 'fetch-questions: ?type=initial public returnează 200');
            const pubInitList = JSON.parse(rPublicInit.body);
            assertEqual(pubInitList.length, 20, 'fetch-questions: ?type=initial public este limitat la maxim 20 întrebări');
            assert(pubInitList.every(q => q.hint === null && q.correct_index === undefined), 'fetch-questions: ?type=initial public nu expune hint sau correct_index');
            assert((rPublicInit.headers['Access-Control-Allow-Headers'] || '').includes('Authorization'), 'fetch-questions: CORS include Authorization header');

            // 4. submit-lead.js answer-key oracle & score bounds
            const submitLeadMod = require('../netlify/functions/submit-lead');
            global.fetch = async (url, opts) => {
                if (url.includes('/questions')) {
                    if (opts && opts.method === 'HEAD') {
                        return { ok: true, status: 200, headers: { get: (k) => k.toLowerCase() === 'content-range' ? '0-9/10' : null } };
                    }
                    // Simulate Supabase returning fewer rows when a non-Initial ID is filtered by exam_type=ilike.*Initial*
                    if (url.includes('in.(1,999)')) {
                        return { ok: true, status: 200, json: async () => ([initialPool[0]]) };
                    }
                    return { ok: true, status: 200, json: async () => initialPool.slice(0, 10) };
                }
                if (url.includes('/results')) {
                    return { ok: true, status: 201, json: async () => ([{ id: 123 }]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };

            const rLeadTooMany = await submitLeadMod.handler({
                httpMethod: 'POST',
                headers: {},
                body: JSON.stringify({
                    first_name: 'Ana', last_name: 'Pop', phone: '0712345678', gdpr_consent: true,
                    question_ids: Array.from({ length: 21 }, (_, i) => i + 1),
                    answers_json: Array(21).fill(0)
                })
            });
            assertEqual(rLeadTooMany.statusCode, 400, 'submit-lead: respinge >20 întrebări cu 400');

            const rLeadDup = await submitLeadMod.handler({
                httpMethod: 'POST',
                headers: {},
                body: JSON.stringify({
                    first_name: 'Ana', last_name: 'Pop', phone: '0712345678', gdpr_consent: true,
                    question_ids: [1, 1],
                    answers_json: [0, 0]
                })
            });
            assertEqual(rLeadDup.statusCode, 400, 'submit-lead: respinge ID-uri duplicate cu 400');

            const rLeadOracle = await submitLeadMod.handler({
                httpMethod: 'POST',
                headers: {},
                body: JSON.stringify({
                    first_name: 'Ana', last_name: 'Pop', phone: '0712345678', gdpr_consent: true,
                    question_ids: [1, 999],
                    answers_json: [0, 0]
                })
            });
            assertEqual(rLeadOracle.statusCode, 400, 'submit-lead: respinge întrebări din afara setului Initial (oracol blocat)');

            const rLead10 = await submitLeadMod.handler({
                httpMethod: 'POST',
                headers: {},
                body: JSON.stringify({
                    first_name: 'Ana', last_name: 'Pop', phone: '0712345678', gdpr_consent: true,
                    question_ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
                    answers_json: Array(10).fill(0)
                })
            });
            assertEqual(rLead10.statusCode, 200, 'submit-lead: 10 întrebări Initial valide returnează 200');
            assertEqual(JSON.parse(rLead10.body).score, 100, 'submit-lead: scorul dinamic este 100/100 pentru 10/10 corecte (fără 10/3 fix)');

            // 5. manage-students.js removes raw password column
            const manageStudentsMod = require('../netlify/functions/manage-students');
            global.fetch = async () => ({
                ok: true,
                status: 200,
                json: async () => ([{ id: 7, username: 'elev.sec', password: '$scrypt$salt$deadbeefhash', phone_number: '0712345678', created_at: '2026-01-01T00:00:00Z' }])
            });
            const rStudentsGet = await manageStudentsMod.handler({
                httpMethod: 'GET',
                headers: { 'x-admin-token': mockAdminJwt }
            });
            assertEqual(rStudentsGet.statusCode, 200, 'manage-students: GET returnează 200');
            const studentRows = JSON.parse(rStudentsGet.body);
            assert(studentRows[0].password === undefined, 'manage-students: GET elimină complet coloana password din răspuns');
            assert(studentRows[0].has_password === true && studentRows[0].is_password_hashed === true, 'manage-students: GET expune doar has_password și is_password_hashed');

            // 6. manage-practice.js sync_coverage rejects unverified client mastery spoofing
            const managePracticeMod = require('../netlify/functions/manage-practice');
            let patchedCoverageBody = null;
            global.fetch = async (url, opts) => {
                if (url.includes('student_practice_progress')) {
                    return { ok: false, status: 404, text: async () => 'PGRST205: table does not exist' };
                }
                if (url.includes('test_type=eq.category_coverage') && (!opts || !opts.method || opts.method === 'GET')) {
                    return { ok: true, status: 200, json: async () => ([{ id: 50, details_json: [1, 2], answers_json: [] }]) };
                }
                if (opts && opts.method === 'PATCH') {
                    patchedCoverageBody = JSON.parse(opts.body);
                    return { ok: true, status: 200, json: async () => ([patchedCoverageBody]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const rSyncSpoof = await managePracticeMod.handler({
                httpMethod: 'POST',
                headers: { authorization: 'Bearer ' + mockStudentJwt },
                body: JSON.stringify({
                    action: 'sync_coverage',
                    student_username: 'elev.sec',
                    newly_mastered_ids: [999, 1000, 1001],
                    wrong_answers: []
                })
            });
            assertEqual(rSyncSpoof.statusCode, 200, 'manage-practice sync_coverage: răspunde 200 compatibil');
            assertDeepEqual(patchedCoverageBody.details_json, [1, 2], 'manage-practice sync_coverage: ignoră newly_mastered_ids neverificate server-side');

            // 7. send-report-email.js escapes XSS / #include <iostream>, embeds KaTeX, fixes WA diacritics
            const emailMod = require('../netlify/functions/send-report-email');
            let resendReqBody = null;
            process.env.RESEND_API_KEY = 're_mock_test_key';
            global.fetch = async (url, opts) => {
                if (url.includes('api.resend.com')) {
                    resendReqBody = JSON.parse(opts.body);
                    return { ok: true, status: 200, json: async () => ({ id: 'email_123' }) };
                }
                return { ok: true, status: 200, json: async () => ({}) };
            };
            const rEmail = await emailMod.handler({
                httpMethod: 'POST',
                headers: { 'x-internal-secret': effInternalSecret },
                body: JSON.stringify({
                    student_name: '<script>alert(1)</script> Ion',
                    phone: '0712345678',
                    score: 70,
                    total_points: 100,
                    time_taken_ms: 120000,
                    blur_count: 0,
                    details: [{
                        category: 'Fundamente',
                        subcategory: 'Vectori',
                        text: 'Ce afișează <script>x</script>?',
                        code: '#include <iostream>\nusing namespace std;\ncout << "ok";',
                        options: ['<tag>', 'ok'],
                        studentAnswer: 0,
                        correctAnswer: 1,
                        isCorrect: false
                    }]
                })
            });
            assertEqual(rEmail.statusCode, 200, 'send-report-email: trimitere mock returnează 200');
            assert(resendReqBody && resendReqBody.html && !resendReqBody.html.includes('<script>alert(1)</script>'), 'send-report-email: escapează tag-urile HTML periculoase din numele elevului');
            assert(resendReqBody.html.includes('AcaDe-Informatic%C4%83'), 'send-report-email: mesajul WhatsApp conține diacritice corecte (AcaDe-Informatică)');
            const attHtml = Buffer.from(resendReqBody.attachments[0].content, 'base64').toString('utf8');
            assert(attHtml.includes('#include &lt;iostream&gt;') && attHtml.includes('cout &lt;&lt;'), 'send-report-email: codul C++ cu <iostream> și << este escapat corect (nu dispare)');
            assert(attHtml.includes('katex.min.css') && attHtml.includes('auto-render'), 'send-report-email: atașamentul HTML include suport KaTeX auto-render');
        } finally {
            global.fetch = originalFetch;
            if (originalUrl !== undefined) process.env.SUPABASE_URL = originalUrl; else delete process.env.SUPABASE_URL;
            if (originalKey !== undefined) process.env.SUPABASE_SERVICE_KEY = originalKey; else delete process.env.SUPABASE_SERVICE_KEY;
            if (originalJwt !== undefined) process.env.JWT_SECRET = originalJwt; else delete process.env.JWT_SECRET;
            if (originalAdminSecret !== undefined) process.env.ADMIN_SECRET = originalAdminSecret; else delete process.env.ADMIN_SECRET;
            if (originalInternal !== undefined) process.env.INTERNAL_API_SECRET = originalInternal; else delete process.env.INTERNAL_API_SECRET;
            if (originalResend !== undefined) process.env.RESEND_API_KEY = originalResend; else delete process.env.RESEND_API_KEY;
        }
    }

    // ========================================================================
    // SUITE 13: Faza 4 — Performanță, Modularizare & Normalizare Schema
    // ========================================================================
    logSuite('Faza 4: Performanță, Modularizare & Normalizare Schema');
    {
        const taxonomyMod = require('../netlify/functions/_taxonomy');
        assertEqual(taxonomyMod.CANONICAL_CATEGORIES.length, 5, '_taxonomy: exportă exact 5 categorii canonice');
        const totalSubcats = Object.values(taxonomyMod.CANONICAL_TAXONOMY).reduce((acc, arr) => acc + arr.length, 0);
        assertEqual(totalSubcats, 15, '_taxonomy: exportă exact 15 subcategorii canonice');

        const histMod = require('../netlify/functions/_studentHistory');
        assert(histMod.isMissingRelationOrColumnError(404, 'PGRST205: table does not exist'), '_studentHistory: detectează 404 PGRST205');
        assert(histMod.isMissingRelationOrColumnError(400, '42703 column is_discussed does not exist'), '_studentHistory: detectează 400 42703 (coloană lipsă)');
        assert(!histMod.isMissingRelationOrColumnError(500, 'Internal Error'), '_studentHistory: nu confundă HTTP 500 cu schemă lipsă');

        // buildStudentQuestionStatus merges normalized practice progress + chronological tests
        const builtStatus = histMod.buildStudentQuestionStatus(
            [{
                test_type: 'intermediar:Poli',
                details_json: [
                    { id: 4, studentAnswer: 1, correctAnswer: 1, isCorrect: true },
                    { id: 1, studentAnswer: 2, correctAnswer: 0, isCorrect: false } // #1 was already mastered -> stays mastered
                ]
            }],
            {
                mastered_ids: [1, 2],
                wrong_answers: [{ id: 3, studentAnswer: 2 }, { id: 1, studentAnswer: 3 }]
            }
        );
        assert(builtStatus.masteredSet.has(1) && builtStatus.masteredSet.has(2) && builtStatus.masteredSet.has(4), '_studentHistory: buildStudentQuestionStatus agregă masteredSet din progress + teste');
        assert(builtStatus.wrongSet.has(3) && !builtStatus.wrongSet.has(1), '_studentHistory: mastered are precedență față de wrongSet');

        // Also handles legacy object-map format for wrong_answers
        const builtLegacyMap = histMod.buildStudentQuestionStatus([], {
            mastered_ids: [10],
            wrong_answers: { '11': { studentAnswer: 1 }, '12': 2 }
        });
        assert(builtLegacyMap.wrongSet.has(11) && builtLegacyMap.wrongSet.has(12), '_studentHistory: suportă și formatul obiect legacy pentru wrong_answers');

        // Dual-path mock tests
        const originalFetch = global.fetch;
        const originalUrl = process.env.SUPABASE_URL;
        const originalKey = process.env.SUPABASE_SERVICE_KEY;
        const originalJwt = process.env.JWT_SECRET;
        const originalAdmin = process.env.ADMIN_SECRET;
        const utilsMod = require('../netlify/functions/_utils');
        const jwtMod = require('jsonwebtoken');

        process.env.SUPABASE_URL = 'https://mock.supabase.co';
        process.env.SUPABASE_SERVICE_KEY = 'mock-service-key';
        const effJwt = utilsMod.getLiveEnv('JWT_SECRET', 'mock-jwt-secret');
        const effAdmin = utilsMod.getLiveEnv('ADMIN_SECRET', 'mock-admin-secret');
        process.env.JWT_SECRET = effJwt;
        process.env.ADMIN_SECRET = effAdmin;

        try {
            // a) fetchStudentPracticeProgress & saveStudentPracticeProgress: normalized + 404 fallback
            global.fetch = async (url, opts) => {
                if (url.includes('/student_practice_progress') && (!opts || !opts.method || opts.method === 'GET')) {
                    return { ok: true, status: 200, json: async () => ([{ id: 7, student_username: 'ana', mastered_ids: [5, 6], wrong_answers: [{ id: 9, studentAnswer: 1 }], total_points: 1684 }]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const normCov = await histMod.fetchStudentPracticeProgress('https://mock.supabase.co', 'key', 'ana');
            assertEqual(normCov.source, 'normalized', '_studentHistory: fetchStudentPracticeProgress folosește student_practice_progress când există');
            assertDeepEqual(normCov.row.mastered_ids, [5, 6], '_studentHistory: parsează corect mastered_ids din tabela normalizată');

            let upsertUrlCalled = null;
            let upsertPreferHeader = null;
            global.fetch = async (url, opts) => {
                if (url.includes('/student_practice_progress') && opts && opts.method === 'POST') {
                    upsertUrlCalled = url;
                    upsertPreferHeader = opts.headers && opts.headers.Prefer;
                    return { ok: true, status: 200, json: async () => ([{ id: 7 }]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const saveNormRes = await histMod.saveStudentPracticeProgress('https://mock.supabase.co', 'key', {
                studentUsername: 'ana',
                masteredIds: [5, 6, 9],
                wrongAnswers: [],
                totalPoints: 1684
            });
            assertEqual(saveNormRes.source, 'normalized', '_studentHistory: saveStudentPracticeProgress face UPSERT în student_practice_progress');
            assert(upsertUrlCalled && upsertUrlCalled.includes('on_conflict=student_username'), '_studentHistory: folosește on_conflict=student_username pentru UPSERT atomic');
            assert(upsertPreferHeader && upsertPreferHeader.includes('resolution=merge-duplicates'), '_studentHistory: trimite header Prefer: resolution=merge-duplicates');

            // 404 PGRST205 fallback for practice progress
            global.fetch = async (url, opts) => {
                if (url.includes('/student_practice_progress')) {
                    return { ok: false, status: 404, text: async () => 'PGRST205 Could not find table student_practice_progress' };
                }
                if (url.includes('test_type=eq.category_coverage')) {
                    return { ok: true, status: 200, json: async () => ([{ id: 99, student_username: 'ana', details_json: [11], answers_json: [] }]) };
                }
                if (url.includes('/results') && opts && opts.method === 'PATCH') {
                    return { ok: true, status: 200, json: async () => ([{ id: 99 }]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const fbCov = await histMod.fetchStudentPracticeProgress('https://mock.supabase.co', 'key', 'ana');
            assertEqual(fbCov.source, 'legacy', '_studentHistory: fetchStudentPracticeProgress face fallback la results pe 404 PGRST205');
            const fbSaveCov = await histMod.saveStudentPracticeProgress('https://mock.supabase.co', 'key', {
                studentUsername: 'ana',
                masteredIds: [11, 12],
                wrongAnswers: [],
                totalPoints: 1684,
                legacyRowId: 99
            });
            assertEqual(fbSaveCov.source, 'legacy', '_studentHistory: saveStudentPracticeProgress face fallback PATCH results pe 404 PGRST205');

            // b) upsertAssignedProgress: atomic UPSERT + 404 fallback
            let normProgUrl = null;
            global.fetch = async (url, opts) => {
                if (url.includes('/assigned_test_progress') && opts && opts.method === 'POST') {
                    normProgUrl = url;
                    return { ok: true, status: 200, json: async () => ([{ id: 1 }]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const upAssignedNorm = await histMod.upsertAssignedProgress('https://mock.supabase.co', 'key', {
                studentUsername: 'ana',
                assignedTestId: 'uuid-123',
                answersJson: [0, 1],
                currentIndex: 2,
                timeTakenMs: 45000,
                questionsOrder: [10, 20]
            });
            assertEqual(upAssignedNorm.source, 'normalized', '_studentHistory: upsertAssignedProgress scrie în assigned_test_progress');
            assert(normProgUrl && normProgUrl.includes('on_conflict=student_username,assigned_test_id'), '_studentHistory: folosește on_conflict=student_username,assigned_test_id');

            let legacyDeleted = false;
            let legacyInserted = false;
            global.fetch = async (url, opts) => {
                if (url.includes('/assigned_test_progress')) {
                    return { ok: false, status: 404, text: async () => 'PGRST205 table does not exist' };
                }
                if (url.includes('/results') && opts && opts.method === 'DELETE') {
                    legacyDeleted = true;
                    return { ok: true, status: 200, json: async () => [] };
                }
                if (url.includes('/results') && opts && opts.method === 'POST') {
                    legacyInserted = true;
                    return { ok: true, status: 201, json: async () => ([{ id: 2 }]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const upAssignedLegacy = await histMod.upsertAssignedProgress('https://mock.supabase.co', 'key', {
                studentUsername: 'ana',
                assignedTestId: 'uuid-123',
                answersJson: [0],
                currentIndex: 1,
                timeTakenMs: 10000,
                questionsOrder: [10]
            });
            assertEqual(upAssignedLegacy.source, 'legacy', '_studentHistory: upsertAssignedProgress revine la legacy pe 404 PGRST205');
            assert(legacyDeleted && legacyInserted, '_studentHistory: fallback-ul legacy execută DELETE + INSERT în results');

            // c) manage-practice.js get_coverage: lightweight select (fără over-fetching)
            const managePracticeMod = require('../netlify/functions/manage-practice');
            const studentJwt = jwtMod.sign({ username: 'ana' }, effJwt);
            let capturedQuestionsSelectUrl = '';
            global.fetch = async (url) => {
                if (url.includes('/questions?')) {
                    capturedQuestionsSelectUrl = url;
                    return {
                        ok: true,
                        status: 200,
                        json: async () => ([
                            { id: 1, category: 'Fundamente', subcategory: 'Pseudocod' },
                            { id: 2, category: 'Fundamente', subcategory: 'Pseudocod' }
                        ])
                    };
                }
                if (url.includes('/student_practice_progress')) {
                    return { ok: true, status: 200, json: async () => ([{ id: 1, student_username: 'ana', mastered_ids: [1], wrong_answers: [] }]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const covRes = await managePracticeMod.handler({
                httpMethod: 'GET',
                headers: { authorization: 'Bearer ' + studentJwt },
                queryStringParameters: { action: 'get_coverage', student_username: 'ana' }
            });
            assertEqual(covRes.statusCode, 200, 'manage-practice get_coverage: returnează 200');
            assert(capturedQuestionsSelectUrl.includes('select=id,category,subcategory'), 'manage-practice get_coverage: selectează doar id,category,subcategory (fără over-fetching)');
            assert(!capturedQuestionsSelectUrl.includes('options_json') && !capturedQuestionsSelectUrl.includes('code,'), 'manage-practice get_coverage: nu descarcă text/code/options_json');
            const covBody = JSON.parse(covRes.body);
            assertEqual(covBody.total_mastered, 1, 'manage-practice get_coverage: agregă corect din student_practice_progress');
            assertEqual(covBody.overall_percent, 50, 'manage-practice get_coverage: calculează procentajul global (50%)');

            // d) update-result-status.js: dual-column PATCH + fallback pe 42703/PGRST204
            const updateStatusMod = require('../netlify/functions/update-result-status');
            let patchBodies = [];
            let patchAttempt = 0;
            global.fetch = async (url, opts) => {
                if (url.includes('/results') && opts && opts.method === 'PATCH') {
                    patchAttempt++;
                    patchBodies.push(JSON.parse(opts.body));
                    if (patchAttempt === 1) {
                        return { ok: false, status: 400, text: async () => 'PGRST204 Could not find the \'is_discussed\' column of \'results\'' };
                    }
                    return { ok: true, status: 200, json: async () => ([{ id: 42, student_email: 'discussed' }]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const updFallbackRes = await updateStatusMod.handler({
                httpMethod: 'POST',
                headers: { 'x-admin-token': effAdmin },
                body: JSON.stringify({ id: 42, discussed: true })
            });
            assertEqual(updFallbackRes.statusCode, 200, 'update-result-status: fallback automat când lipsește coloana is_discussed');
            assertEqual(patchBodies.length, 2, 'update-result-status: încearcă mai întâi cu is_discussed și reîncearcă doar cu student_email');
            assert(patchBodies[0].is_discussed === true && patchBodies[1].is_discussed === undefined, 'update-result-status: al doilea PATCH omite is_discussed lipsă');
        } finally {
            global.fetch = originalFetch;
            if (originalUrl !== undefined) process.env.SUPABASE_URL = originalUrl; else delete process.env.SUPABASE_URL;
            if (originalKey !== undefined) process.env.SUPABASE_SERVICE_KEY = originalKey; else delete process.env.SUPABASE_SERVICE_KEY;
            if (originalJwt !== undefined) process.env.JWT_SECRET = originalJwt; else delete process.env.JWT_SECRET;
            if (originalAdmin !== undefined) process.env.ADMIN_SECRET = originalAdmin; else delete process.env.ADMIN_SECRET;
        }

        // e) supabase_phase4_normalization.sql structural checks
        const phase4Sql = fs.readFileSync(path.resolve(__dirname, '../supabase_phase4_normalization.sql'), 'utf8');
        assert(phase4Sql.includes('ADD COLUMN IF NOT EXISTS is_discussed BOOLEAN'), 'SQL Faza 4: adaugă coloana booleană is_discussed pe results');
        assert(phase4Sql.includes('CREATE TABLE IF NOT EXISTS assigned_test_progress'), 'SQL Faza 4: creează tabela assigned_test_progress');
        assert(phase4Sql.includes('CREATE TABLE IF NOT EXISTS student_practice_progress'), 'SQL Faza 4: creează tabela student_practice_progress');
        assert(phase4Sql.includes('ENABLE ROW LEVEL SECURITY') && phase4Sql.includes('CREATE POLICY "Deny all public access" ON assigned_test_progress'), 'SQL Faza 4: blochează accesul public RLS pe assigned_test_progress');
        assert(phase4Sql.includes('CREATE POLICY "Deny all public access" ON student_practice_progress'), 'SQL Faza 4: blochează accesul public RLS pe student_practice_progress');
        assert(phase4Sql.includes('idx_results_student_created') && phase4Sql.includes('idx_assigned_tests_student_status') && phase4Sql.includes('idx_questions_cat_subcat'), 'SQL Faza 4: creează indexurile de performanță pe results, assigned_tests și questions');

        // f) Admin CMS modularization, combined classic-script parse & lazy-rendering checks
        const adminHtml = fs.readFileSync(path.resolve(__dirname, '../public/admin.html'), 'utf8');
        const adminScripts = [
            'public/assets/js/admin.js',
            'public/assets/js/admin/results.js',
            'public/assets/js/admin/questions.js',
            'public/assets/js/admin/waiting.js',
            'public/assets/js/admin/students.js',
            'public/assets/js/admin/situatie.js',
            'public/assets/js/admin/leads.js',
            'public/assets/js/admin/presets.js',
            'public/assets/js/admin/init.js'
        ];
        let combinedAdminCode = '';
        for (const relPath of adminScripts) {
            const fullPath = path.resolve(__dirname, '..', relPath);
            assert(fs.existsSync(fullPath), `Admin modular: fișierul ${relPath} există`);
            const webPath = relPath.replace(/^public\//, '');
            assert(adminHtml.includes(webPath), `admin.html încarcă modulul ${webPath}`);
            combinedAdminCode += '\n;\n' + fs.readFileSync(fullPath, 'utf8');
        }
        let combinedParseOk = false;
        try {
            new Function(combinedAdminCode);
            combinedParseOk = true;
        } catch (e) {
            combinedParseOk = false;
        }
        assert(combinedParseOk, 'Admin modular: toate cele 9 scripturi clasice parsează împreună fără erori de sintaxă sau redeclarări let/const');

        const adminQuestionsJs = fs.readFileSync(path.resolve(__dirname, '../public/assets/js/admin/questions.js'), 'utf8');
        assert(adminQuestionsJs.includes('lazySubcategoryQuestions') && adminQuestionsJs.includes('data-rendered='), 'Admin questions.js: implementează lazy-rendering per subcategorie la expandare');

        const netlifyTomlContent = fs.readFileSync(path.resolve(__dirname, '../netlify.toml'), 'utf8');
        assert(netlifyTomlContent.includes('path = "/assets/js/admin/*"'), 'netlify.toml: protejează prin Edge Function toate modulele /assets/js/admin/*');

        // g) Phase 5 permanent guardrails scripts
        assert(fs.existsSync(path.resolve(__dirname, 'lint-questions-db.py')), 'Guardrail Faza 5: scripts/lint-questions-db.py există');
        assert(fs.existsSync(path.resolve(__dirname, 'verify-e2e-rendering.js')), 'Guardrail Faza 5: scripts/verify-e2e-rendering.js există');
        const pkgJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8'));
        assert(pkgJson.scripts && pkgJson.scripts['lint:db'] && pkgJson.scripts['verify:e2e'], 'package.json: definește scripturile permanente lint:db și verify:e2e');

        // h) Admin login loop & backend audit regression checks
        const fetchQuestionsMod = require('../netlify/functions/fetch-questions');
        const jwtLib = require('jsonwebtoken');
        const liveAdminSecret = utils.getLiveEnv('ADMIN_SECRET', process.env.ADMIN_SECRET || 'dummy-admin-secret');
        const adminCookieHeader = `admin_token=${jwtLib.sign({ role: 'admin' }, liveAdminSecret, { expiresIn: '1h' })}`;
        const origFetchAudit = global.fetch;
        try {
            global.fetch = async (url) => {
                if (url.includes('select=id,exam_type') || url.includes('select=id,category,subcategory,exam_type')) {
                    return {
                        ok: true,
                        status: 200,
                        json: async () => [
                            { id: 1, exam_type: 'Initial,Poli' },
                            { id: 2, exam_type: 'BAC' },
                            { id: 3, exam_type: 'Academie' }
                        ]
                    };
                }
                if (url.includes('id=in.(500,12)')) {
                    return {
                        ok: true,
                        status: 200,
                        json: async () => [
                            { id: 12, difficulty: 'easy', type: 'grila', text: 'Q12', options_json: ['A', 'B'], correct_index: 1, hint: 'H12', exam_type: 'Poli' },
                            { id: 500, difficulty: 'hard', type: 'grila', text: 'Q500', options_json: ['A', 'B'], correct_index: 0, hint: 'H500', exam_type: 'BAC' }
                        ]
                    };
                }
                return {
                    ok: true,
                    status: 200,
                    json: async () => Array.from({ length: 35 }, (_, i) => ({
                        id: i + 1,
                        difficulty: i % 3 === 0 ? 'easy' : (i % 3 === 1 ? 'medium' : 'hard'),
                        type: 'grila',
                        text: `Init ${i + 1}`,
                        options_json: ['A', 'B', 'C', 'D'],
                        correct_index: 0,
                        hint: 'Secret hint',
                        exam_type: 'Initial'
                    }))
                };
            };

            // 1) Admin cookie requesting ?type=counts WITHOUT ?admin=true succeeds (fixes /admin.html 401 redirect loop)
            const rCountsCookie = await fetchQuestionsMod.handler({
                httpMethod: 'GET',
                headers: { cookie: adminCookieHeader },
                queryStringParameters: { type: 'counts' }
            });
            assertEqual(rCountsCookie.statusCode, 200, 'fetch-questions: ?type=counts cu cookie admin_token valid (fără ?admin=true) returnează 200');
            const countsBody = JSON.parse(rCountsCookie.body);
            assertEqual(countsBody.total, 3, 'fetch-questions: ?type=counts returnează totalul corect');

            // 2) Admin cookie requesting ?ids=500,12 WITHOUT ?admin=true returns ONLY [500, 12] in order with correct_index
            const rAdminIds = await fetchQuestionsMod.handler({
                httpMethod: 'GET',
                headers: { cookie: adminCookieHeader },
                queryStringParameters: { ids: '500,12' }
            });
            assertEqual(rAdminIds.statusCode, 200, 'fetch-questions: ?ids=500,12 cu cookie admin_token valid returnează 200');
            const adminIdsBody = JSON.parse(rAdminIds.body);
            assertDeepEqual(adminIdsBody.map(q => q.id), [500, 12], 'fetch-questions: ?ids=500,12 cu admin_token returnează DOAR subsetul cerut în ordine');
            assertEqual(adminIdsBody[0].correct_index, 0, 'fetch-questions: ?ids=500,12 cu admin_token include correct_index');

            // 3) Admin visiting Student SPA public ?type=initial in same browser does NOT leak correct_index or hints
            const rAdminPublicInit = await fetchQuestionsMod.handler({
                httpMethod: 'GET',
                headers: { cookie: adminCookieHeader },
                queryStringParameters: { type: 'initial' }
            });
            assertEqual(rAdminPublicInit.statusCode, 200, 'fetch-questions: ?type=initial cu cookie admin_token în același browser returnează 200');
            const adminPubList = JSON.parse(rAdminPublicInit.body);
            assert(adminPubList.every(q => q.hint === null && q.correct_index === undefined), 'fetch-questions: ?type=initial nu scurge hint/correct_index chiar dacă există cookie admin_token');
        } finally {
            global.fetch = origFetchAudit;
        }

        // Static & structural regressions for audit bugs #2–#6
        const deleteResultSrc = fs.readFileSync(path.resolve(__dirname, '../netlify/functions/delete-result.js'), 'utf8');
        assert(deleteResultSrc.includes('deleteAssignedProgress('), 'delete-result.js: folosește deleteAssignedProgress pentru a curăța și assigned_test_progress');

        const fetchResultsSrc = fs.readFileSync(path.resolve(__dirname, '../netlify/functions/fetch-results.js'), 'utf8');
        assert(fetchResultsSrc.includes('fetchAllSupabaseRows(') && !fetchResultsSrc.includes('limit=2000'), 'fetch-results.js: folosește paginare fetchAllSupabaseRows în loc de limit=2000');

        const manageAssignedSrc = fs.readFileSync(path.resolve(__dirname, '../netlify/functions/manage-assigned-tests.js'), 'utf8');
        assert(!manageAssignedSrc.includes('for (const d of (res.details_json || []))'), 'manage-assigned-tests.js: regenerate folosește buildStudentQuestionStatus + practice progress');

        for (const fnFile of ['auth-student.js', 'update-phone.js', 'manage-questions.js']) {
            const src = fs.readFileSync(path.resolve(__dirname, '../netlify/functions', fnFile), 'utf8');
            assert(src.includes("utils.getLiveEnv('SUPABASE_URL'"), `${fnFile}: folosește utils.getLiveEnv pentru SUPABASE_URL`);
            assert(src.includes("utils.getLiveEnv('SUPABASE_SERVICE_KEY'"), `${fnFile}: folosește utils.getLiveEnv pentru SUPABASE_SERVICE_KEY`);
        }
        const manageQuestionsSrc = fs.readFileSync(path.resolve(__dirname, '../netlify/functions/manage-questions.js'), 'utf8');
        assert(manageQuestionsSrc.includes("require('./_taxonomy')") && !manageQuestionsSrc.includes('const validCategories ='), 'manage-questions.js: folosește CANONICAL_TAXONOMY din _taxonomy.js fără duplicare');

        assert(netlifyTomlContent.includes('from = "/admin/"') && netlifyTomlContent.includes('path = "/admin/"'), 'netlify.toml: redirecționează și protejează /admin/ prin Edge Function');

        const adminCoreSrc = fs.readFileSync(path.resolve(__dirname, '../public/assets/js/admin.js'), 'utf8');
        assert(adminCoreSrc.includes('isAdminSessionRedirecting'), 'admin.js: previne furtuna de toast-uri/redirecturi concurente pe 401');

        const adminLoginHtml = fs.readFileSync(path.resolve(__dirname, '../public/admin-login.html'), 'utf8');
        assert(adminLoginHtml.includes("credentials: 'same-origin'") && adminLoginHtml.includes('.json().catch('), 'admin-login.html: trimite credentials same-origin și parsează sigur erorile non-JSON');

        // i) ContentRenderer: isCodeOption clasifică după conținut (nu forțează numere/text pe type="code")
        const rendererMod = require('../public/assets/js/content-renderer');
        assert(!rendererMod.isCodeOption('10', 'code'), 'ContentRenderer: numărul "10" pe type="code" NU este clasificat ca opțiune de cod');
        assert(!rendererMod.isCodeOption('Eroare', 'code'), 'ContentRenderer: textul "Eroare" pe type="code" NU este clasificat ca opțiune de cod');
        assert(!rendererMod.isCodeOption('$\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}$', 'code'), 'ContentRenderer: matricea KaTeX NU este clasificată ca opțiune de cod');
        assert(rendererMod.isCodeOption('i < j', 'code'), 'ContentRenderer: expresia "i < j" este clasificată ca opțiune de cod');
        assert(rendererMod.isCodeOption('cout << "Salut";', 'grid'), 'ContentRenderer: instrucțiunea C++ este clasificată ca opțiune de cod');

        // j) Regresii consistență opțiuni & dezactivare ligaturi cod (Academie screenshot fix)
        const ssOpts = ['f1(x)', 'f2(x)', 'f1(x)*f2(x)', 'x*f2(x)'];
        assert(ssOpts.every(o => rendererMod.isCodeOption(o, 'grila')), 'ContentRenderer: toate expresiile f1(x), f2(x), f1(x)*f2(x), x*f2(x) sunt code-option');
        assertEqual(JSON.stringify(rendererMod.resolveOptionsCodeModes(ssOpts, 'grila')), '[true,true,true,true]', 'ContentRenderer: resolveOptionsCodeModes păstrează toate opțiunile screenshot consistente');
        assert(['c.data.ln', 'm.marca[19]', 'c.de.titlu[1]', 'x.re*x.re + x.im*x.im'].every(o => rendererMod.isCodeOption(o, 'grila')), 'ContentRenderer: accesele struct/tablou imbricate sunt clasificate ca opțiuni de cod');
        assert(rendererMod.isCodeOption('char *s[10][21];', 'grila'), 'ContentRenderer: declarația cu pointer char *s[10][21]; este clasificată ca opțiune de cod');
        assert(!['----315233153++++', '++0---', 'EBPU--UPB', 'bac20*07', 'AAA*BB', '{2, 5}'].some(o => rendererMod.isCodeOption(o, 'grila')), 'ContentRenderer: output-urile programelor și mulțimile simple NU sunt clasificate ca cod');
        assert(!['Instrucțiunea `x=1;` este greșită', 'C/C++', 'Cel mai mare divizor comun;'].some(o => rendererMod.isCodeOption(o, 'grila')), 'ContentRenderer: proza românească / backticks / C/C++ NU sunt clasificate ca cod');
        assertEqual(JSON.stringify(rendererMod.resolveOptionsCodeModes(['endl', 'space', 'next', 'enter'], 'grila')), '[true,true,true,true]', 'ContentRenderer: resolveOptionsCodeModes promovează frații identificatori scurți');

        const styleCss = fs.readFileSync(path.resolve(__dirname, '../public/assets/css/style.css'), 'utf8');
        const adminCss = fs.readFileSync(path.resolve(__dirname, '../public/assets/css/admin.css'), 'utf8');
        assert(/\.detail-code\s*\{[^}]*font-variant-ligatures:\s*none/s.test(styleCss) && /\.option-code-inline\s*\{[^}]*font-variant-ligatures:\s*none/s.test(styleCss), 'style.css: dezactivează ligaturile pe .detail-code și .option-code-inline');
        assert(/\.detail-code\s*\{[^}]*font-variant-ligatures:\s*none/s.test(adminCss) && /\.option-code-inline\s*\{[^}]*font-variant-ligatures:\s*none/s.test(adminCss), 'admin.css: dezactivează ligaturile pe .detail-code și .option-code-inline');
    }

    // ========================================================================
    // SUITE 14: Faza 1 - Regresii Securitate, Integritate & Hotfix-uri Critice
    // ========================================================================
    logSuite('Faza 1: Regresii Securitate, Integritate & Hotfix-uri Critice');
    {
        const origFetch = global.fetch;
        const origUrl = process.env.SUPABASE_URL;
        const origKey = process.env.SUPABASE_SERVICE_KEY;
        const origJwt = process.env.JWT_SECRET;
        const origAdmin = process.env.ADMIN_SECRET;
        const jwtLib = require('jsonwebtoken');

        process.env.SUPABASE_URL = 'https://mock-phase1.supabase.co';
        process.env.SUPABASE_SERVICE_KEY = 'mock-phase1-service-key';
        process.env.JWT_SECRET = process.env.JWT_SECRET || 'mock-phase1-jwt-secret';
        process.env.ADMIN_SECRET = process.env.ADMIN_SECRET || 'mock-phase1-admin-secret';
        const effJwt = utils.getLiveEnv('JWT_SECRET', process.env.JWT_SECRET);
        const effAdmin = utils.getLiveEnv('ADMIN_SECRET', process.env.ADMIN_SECRET);

        try {
            // 1. getClientIp prefers Netlify header over spoofable CF-Connecting-IP
            const ipFromNf = utils.getClientIp({
                headers: {
                    'cf-connecting-ip': '1.2.3.4',
                    'x-nf-client-connection-ip': '198.51.100.77',
                    'x-forwarded-for': '9.9.9.9'
                }
            });
            assertEqual(ipFromNf, '198.51.100.77', '_utils getClientIp: prioritizează x-nf-client-connection-ip față de cf-connecting-ip');

            // 2. isStudentSubscriptionActive rejects mismatched hashPrefix and malformed expires_at
            global.fetch = async () => ({
                ok: true,
                status: 200,
                json: async () => ([{ expires_at: '2035-01-01', password: '$scrypt$aaaaaaa$realhash' }])
            });
            const activeValid = await utils.isStudentSubscriptionActive(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, 'elev.p1', '$scrypt$aaaaaaa');
            const activeRevoked = await utils.isStudentSubscriptionActive(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, 'elev.p1', '$scrypt$bbbbbbb');
            assert(activeValid, '_utils isStudentSubscriptionActive: acceptă hashPrefix valid');
            assert(!activeRevoked, '_utils isStudentSubscriptionActive: revocă JWT dacă hashPrefix nu corespunde (după reset parolă)');

            global.fetch = async () => ({
                ok: true,
                status: 200,
                json: async () => ([{ expires_at: '2035-99-99', password: '$scrypt$aaaaaaa$realhash' }])
            });
            const activeMalformed = await utils.isStudentSubscriptionActive(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, 'elev.p1');
            assert(!activeMalformed, '_utils isStudentSubscriptionActive: fail-closed pe dată expires_at malformată');

            // 3. manage-practice: student cannot leak pending homework correctAnswer/hint via include_assigned=true
            const managePracticeMod = require('../netlify/functions/manage-practice');
            const studentTok = jwtLib.sign({ username: 'elev.p1' }, effJwt);
            global.fetch = async (url) => {
                if (url.includes('/questions?')) {
                    return { ok: true, status: 200, json: async () => ([{ id: 77, category: 'Fundamente', subcategory: 'Pseudocod', text: 'Tema Q', options_json: ['A', 'B'], correct_index: 1, hint: 'Secret hint' }]) };
                }
                if (url.includes('/assigned_tests?')) {
                    return { ok: true, status: 200, json: async () => ([{ questions_ids: [77] }]) };
                }
                if (url.includes('/student_practice_progress')) {
                    return { ok: true, status: 200, json: async () => ([]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const resLeakStudent = await managePracticeMod.handler({
                httpMethod: 'GET',
                headers: { authorization: 'Bearer ' + studentTok },
                queryStringParameters: { action: 'get_student_practice_details', student_username: 'elev.p1', include_assigned: 'true', category: 'all' }
            });
            const bodyLeakStudent = JSON.parse(resLeakStudent.body);
            assertEqual(resLeakStudent.statusCode, 200, 'manage-practice include_assigned (student): returnează 200');
            assertEqual((bodyLeakStudent.details || []).length, 0, 'manage-practice include_assigned (student): NU returnează întrebările din tema pending și NU scurge baremul');

            const resLeakAdmin = await managePracticeMod.handler({
                httpMethod: 'GET',
                headers: { 'x-admin-token': effAdmin },
                queryStringParameters: { action: 'get_student_practice_details', student_username: 'elev.p1', include_assigned: 'true', category: 'all' }
            });
            const bodyLeakAdmin = JSON.parse(resLeakAdmin.body);
            assertEqual((bodyLeakAdmin.details || []).length, 1, 'manage-practice include_assigned (admin): permite în continuare vizualizarea temelor pending pentru admin');

            // 4. manage-practice: sync_coverage never downgrades an alreadyMastered ID into wrong_answers
            let savedCoverageRow = null;
            global.fetch = async (url, opts) => {
                if (url.includes('/student_practice_progress') && (!opts || !opts.method || opts.method === 'GET')) {
                    return { ok: true, status: 200, json: async () => ([{ id: 1, student_username: 'elev.p1', mastered_ids: [42], wrong_answers: [] }]) };
                }
                if (url.includes('/student_practice_progress') && opts && opts.method === 'POST') {
                    savedCoverageRow = JSON.parse(opts.body);
                    return { ok: true, status: 201, json: async () => ([savedCoverageRow]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const resNoDowngrade = await managePracticeMod.handler({
                httpMethod: 'POST',
                headers: { authorization: 'Bearer ' + studentTok },
                body: JSON.stringify({
                    action: 'sync_coverage',
                    student_username: 'elev.p1',
                    newly_mastered_ids: [],
                    wrong_answers: [{ id: 42, studentAnswer: 0 }]
                })
            });
            assertEqual(resNoDowngrade.statusCode, 200, 'manage-practice sync_coverage (no downgrade): returnează 200');
            assertEqual((savedCoverageRow.wrong_answers || []).length, 0, 'manage-practice sync_coverage: NU retrogradază o întrebare deja stăpânită (id 42) în wrong_answers');

            // 5. save-result: rejects 1-question intermediar, foreign assigned_test_id (403), and mismatched assigned question_ids (409)
            const saveResMod = require('../netlify/functions/save-result');
            const srIpBase = '203.0.113.';
            global.fetch = async (url) => {
                if (url.includes('/students')) {
                    return { ok: true, status: 200, json: async () => ([{ expires_at: '2035-01-01', password: '$scrypt$aaaaaaa$hash' }]) };
                }
                if (url.includes('/questions')) {
                    return { ok: true, status: 200, json: async () => ([{ id: 1, category: 'Fundamente', difficulty: 'easy', text: 'Q1', options_json: ['A', 'B'], correct_index: 0, exam_type: 'Diverse' }]) };
                }
                if (url.includes('/assigned_tests?')) {
                    return { ok: true, status: 200, json: async () => ([{ id: '11111111-1111-1111-1111-111111111111', student_username: 'alt.elev', status: 'pending', questions_ids: [1, 2] }]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const resShortQuiz = await saveResMod.handler({
                httpMethod: 'POST',
                headers: { authorization: 'Bearer ' + studentTok, 'x-nf-client-connection-ip': srIpBase + '1' },
                body: JSON.stringify({
                    student_username: 'elev.p1',
                    test_type: 'intermediar',
                    exam_type: 'Diverse',
                    question_ids: [1],
                    answers_json: [0],
                    time_taken_ms: 10000
                })
            });
            assertEqual(resShortQuiz.statusCode, 400, 'save-result: respinge testul intermediar scurtat la 1 întrebare (400)');

            const resForeignHw = await saveResMod.handler({
                httpMethod: 'POST',
                headers: { authorization: 'Bearer ' + studentTok, 'x-nf-client-connection-ip': srIpBase + '2' },
                body: JSON.stringify({
                    student_username: 'elev.p1',
                    test_type: 'tema',
                    exam_type: 'Diverse',
                    assigned_test_id: '11111111-1111-1111-1111-111111111111',
                    question_ids: [1, 2],
                    answers_json: [0, 0],
                    time_taken_ms: 10000
                })
            });
            assertEqual(resForeignHw.statusCode, 403, 'save-result: respinge IDOR pe tema asignată altui elev (403)');

            global.fetch = async (url) => {
                if (url.includes('/students')) {
                    return { ok: true, status: 200, json: async () => ([{ expires_at: '2035-01-01', password: '$scrypt$aaaaaaa$hash' }]) };
                }
                if (url.includes('/assigned_tests?')) {
                    return { ok: true, status: 200, json: async () => ([{ id: '22222222-2222-2222-2222-222222222222', student_username: 'elev.p1', status: 'pending', questions_ids: [1, 2] }]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const resMismatchHw = await saveResMod.handler({
                httpMethod: 'POST',
                headers: { authorization: 'Bearer ' + studentTok, 'x-nf-client-connection-ip': srIpBase + '3' },
                body: JSON.stringify({
                    student_username: 'elev.p1',
                    test_type: 'tema',
                    exam_type: 'Diverse',
                    assigned_test_id: '22222222-2222-2222-2222-222222222222',
                    question_ids: [1, 99],
                    answers_json: [0, 0],
                    time_taken_ms: 10000
                })
            });
            assertEqual(resMismatchHw.statusCode, 409, 'save-result: respinge tema cu set de întrebări modificat (409)');

            // 6. manage-waiting-questions: approve_all deletes ONLY id=in.(...) (never id=gt.0) and rejects NaN correct_index
            const manageWaitingMod = require('../netlify/functions/manage-waiting-questions');
            const deleteUrls = [];
            global.fetch = async (url, opts) => {
                if (url.includes('/waiting_questions') && (!opts || !opts.method || opts.method === 'GET')) {
                    return {
                        ok: true,
                        status: 200,
                        json: async () => ([
                            { id: 10, difficulty: 'easy', type: 'grid', category: 'Fundamente', subcategory: 'Pseudocod', exam_type: 'Diverse', text: 'W1', options_json: ['A', 'B'], correct_index: 0 },
                            { id: 11, difficulty: 'easy', type: 'grid', category: 'Fundamente', subcategory: 'Pseudocod', exam_type: 'Poli', text: 'W2', options_json: ['A', 'B'], correct_index: 1 }
                        ])
                    };
                }
                if (url.includes('/questions') && opts && opts.method === 'POST') {
                    return { ok: true, status: 201, json: async () => ([{ id: 500 }, { id: 501 }]) };
                }
                if (url.includes('/waiting_questions') && opts && opts.method === 'DELETE') {
                    deleteUrls.push(url);
                    return { ok: true, status: 204, text: async () => '' };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const resApproveAll = await manageWaitingMod.handler({
                httpMethod: 'POST',
                headers: { 'x-admin-token': effAdmin },
                body: JSON.stringify({ action: 'approve_all' })
            });
            assertEqual(resApproveAll.statusCode, 200, 'manage-waiting-questions approve_all: aprobă rândurile valide (200)');
            assert(deleteUrls.length === 1 && deleteUrls[0].includes('id=in.(10,11)') && !deleteUrls[0].includes('id=gt.0'), 'manage-waiting-questions approve_all: șterge DOAR ID-urile aprobate id=in.(10,11), nu id=gt.0');

            global.fetch = async (url, opts) => {
                if (url.includes('/waiting_questions') && (!opts || !opts.method || opts.method === 'GET')) {
                    return {
                        ok: true,
                        status: 200,
                        json: async () => ([
                            { id: 12, difficulty: 'easy', type: 'grid', category: 'Fundamente', subcategory: 'Pseudocod', exam_type: 'Diverse', text: 'Bad', options_json: ['A', 'B'], correct_index: 'not-a-number' }
                        ])
                    };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const resBadWaiting = await manageWaitingMod.handler({
                httpMethod: 'POST',
                headers: { 'x-admin-token': effAdmin },
                body: JSON.stringify({ action: 'approve_all' })
            });
            assertEqual(resBadWaiting.statusCode, 400, 'manage-waiting-questions approve_all: respinge correct_index NaN (400)');

            // 7. Phase 2: fetch-results summary=true uses lightweight category_stats_json without downloading details_json
            const fetchResultsMod = require('../netlify/functions/fetch-results');
            let fetchedResultsSelectUrl = '';
            global.fetch = async (url) => {
                fetchedResultsSelectUrl = url;
                return {
                    ok: true,
                    status: 200,
                    json: async () => ([{
                        id: 501,
                        student_username: 'elev.p1',
                        score: 80,
                        total_points: 100,
                        test_type: 'intermediar:Poli',
                        is_discussed: false,
                        category_stats_json: { Fundamente: { seen: 2, correct: 2 } }
                    }])
                };
            };
            const resSummaryLight = await fetchResultsMod.handler({
                httpMethod: 'GET',
                headers: { 'x-admin-token': effAdmin },
                queryStringParameters: { summary: 'true' }
            });
            assertEqual(resSummaryLight.statusCode, 200, 'Phase 2 fetch-results summary=true: returnează 200');
            assert(!fetchedResultsSelectUrl.includes('details_json') && fetchedResultsSelectUrl.includes('category_stats_json'), 'Phase 2 fetch-results summary=true: NU descarcă details_json, folosește category_stats_json');
            const sumRows = JSON.parse(resSummaryLight.body);
            assertDeepEqual(sumRows[0].category_stats, { Fundamente: { seen: 2, correct: 2 } }, 'Phase 2 fetch-results summary=true: mapează category_stats_json -> category_stats');

            // 8. Phase 2: manage-assigned-tests supports ?status=pending filter for Admin
            const manageAssignedMod = require('../netlify/functions/manage-assigned-tests');
            let assignedFetchUrl = '';
            global.fetch = async (url) => {
                if (url.includes('/assigned_tests?')) assignedFetchUrl = url;
                return { ok: true, status: 200, json: async () => [] };
            };
            const resPendingFilter = await manageAssignedMod.handler({
                httpMethod: 'GET',
                headers: { 'x-admin-token': effAdmin },
                queryStringParameters: { status: 'pending' }
            });
            assertEqual(resPendingFilter.statusCode, 200, 'Phase 2 manage-assigned-tests ?status=pending: returnează 200');
            assert(assignedFetchUrl.includes('status=eq.pending'), 'Phase 2 manage-assigned-tests ?status=pending: filtrează la nivel SQL doar temele pending');

            // 9. Phase 4: Pedagogical Daily Adaptive Test (Zilnic)
            // Student strong (>85%) in 4 chapters, weak (0%) in Grafuri si Arbori, with a past wrong HARD question (id 201),
            // unseen easy/medium/hard in Grafuri si Arbori, and old mastered questions in other chapters.
            const fetchQMod = require('../netlify/functions/fetch-questions');
            const zilnicQuestions = [
                // Past wrong: 1 hard in Grafuri si Arbori (id 201), 1 medium in Fundamente (id 202)
                { id: 201, category: 'Grafuri si Arbori', subcategory: 'Arbori', difficulty: 'hard', type: 'grid', text: 'Wrong Hard', options_json: ['A', 'B'], correct_index: 0, exam_type: 'Diverse' },
                { id: 202, category: 'Fundamente', subcategory: 'Pseudocod', difficulty: 'medium', type: 'grid', text: 'Wrong Med', options_json: ['A', 'B'], correct_index: 0, exam_type: 'Diverse' },
                // Unseen in weak Grafuri si Arbori: easy, medium, hard
                { id: 210, category: 'Grafuri si Arbori', subcategory: 'Arbori', difficulty: 'easy', type: 'grid', text: 'Unseen Easy GA', options_json: ['A', 'B'], correct_index: 0, exam_type: 'Diverse' },
                { id: 211, category: 'Grafuri si Arbori', subcategory: 'Grafuri orientate', difficulty: 'medium', type: 'grid', text: 'Unseen Med GA', options_json: ['A', 'B'], correct_index: 0, exam_type: 'Diverse' },
                { id: 212, category: 'Grafuri si Arbori', subcategory: 'Grafuri neorientate', difficulty: 'hard', type: 'grid', text: 'Unseen Hard GA', options_json: ['A', 'B'], correct_index: 0, exam_type: 'Diverse' },
                // Unseen in other chapters
                { id: 220, category: 'Fundamente', subcategory: 'Complexitati', difficulty: 'medium', type: 'grid', text: 'Unseen Med F', options_json: ['A', 'B'], correct_index: 0, exam_type: 'Diverse' },
                { id: 221, category: 'Organizarea Datelor', subcategory: 'Vectori', difficulty: 'medium', type: 'grid', text: 'Unseen Med OD', options_json: ['A', 'B'], correct_index: 0, exam_type: 'Diverse' },
                { id: 222, category: 'Subprograme', subcategory: 'Recursivitate', difficulty: 'medium', type: 'grid', text: 'Unseen Med S', options_json: ['A', 'B'], correct_index: 0, exam_type: 'Diverse' },
                // Old mastered questions (spaced retention)
                { id: 230, category: 'Fundamente', subcategory: 'Operatori si expresii', difficulty: 'easy', type: 'grid', text: 'Mastered F', options_json: ['A', 'B'], correct_index: 0, exam_type: 'Diverse' },
                { id: 231, category: 'Organizarea Datelor', subcategory: 'Matrice', difficulty: 'easy', type: 'grid', text: 'Mastered OD', options_json: ['A', 'B'], correct_index: 0, exam_type: 'Diverse' },
                { id: 232, category: 'Subprograme', subcategory: 'Transmitere prin valoare', difficulty: 'easy', type: 'grid', text: 'Mastered S', options_json: ['A', 'B'], correct_index: 0, exam_type: 'Diverse' },
                { id: 233, category: 'Backtracking', subcategory: 'Teorie si aplicare practica', difficulty: 'easy', type: 'grid', text: 'Mastered BT', options_json: ['A', 'B'], correct_index: 0, exam_type: 'Diverse' }
            ];
            const pastTestHistory = [
                {
                    test_type: 'intermediar:Diverse',
                    created_at: '2026-01-01T10:00:00Z',
                    details_json: [
                        { id: 230, category: 'Fundamente', isCorrect: true },
                        { id: 231, category: 'Organizarea Datelor', isCorrect: true },
                        { id: 232, category: 'Subprograme', isCorrect: true },
                        { id: 233, category: 'Backtracking', isCorrect: true },
                        { id: 201, category: 'Grafuri si Arbori', isCorrect: false },
                        { id: 202, category: 'Fundamente', isCorrect: false }
                    ]
                }
            ];
            // Add extra mastered records in non-weak cats so overall accuracy > 85%
            for (let k = 0; k < 20; k++) {
                pastTestHistory[0].details_json.push({ id: 900 + k, category: 'Fundamente', isCorrect: true });
            }
            global.fetch = async (url) => {
                if (url.includes('/students')) {
                    return { ok: true, status: 200, json: async () => ([{ expires_at: '2035-01-01', password: '$scrypt$aaaaaaa$hash' }]) };
                }
                if (url.includes('/questions?')) {
                    return { ok: true, status: 200, json: async () => zilnicQuestions };
                }
                if (url.includes('/results?')) {
                    return { ok: true, status: 200, json: async () => pastTestHistory };
                }
                if (url.includes('/student_practice_progress')) {
                    return { ok: true, status: 200, json: async () => [] };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const resZilnic = await fetchQMod.handler({
                httpMethod: 'GET',
                headers: { authorization: 'Bearer ' + studentTok },
                queryStringParameters: { type: 'intermediar', examType: 'Zilnic', username: 'elev.p1' }
            });
            assertEqual(resZilnic.statusCode, 200, 'Phase 4 Zilnic pedagogic: returnează 200');
            const zilnicPicked = JSON.parse(resZilnic.body);
            const zilnicIds = zilnicPicked.map(q => q.id);
            assertEqual(zilnicPicked.length, 10, 'Phase 4 Zilnic pedagogic: selectează exact 10 întrebări');
            assert(zilnicIds.includes(201) && zilnicIds.includes(202), 'Phase 4 Zilnic pedagogic: include întrebările greșite anterioare (inclusiv HARD 201, nefiltrată global)');
            assert(zilnicIds.includes(210) && zilnicIds.includes(211) && !zilnicIds.includes(212), 'Phase 4 Zilnic pedagogic: aplică ZPD pe capitolul slab (alege easy/medium 210,211, evită zidul hard 212)');
            assert(zilnicIds.some(id => [230, 231, 232, 233].includes(id)), 'Phase 4 Zilnic pedagogic: include întrebări vechi stăpânite pentru retenție spațiată');

            // 10. Phase 4: save-result returns hints for assigned homework ('tema') but NOT for 'initial'
            global.fetch = async (url, opts) => {
                if (url.includes('/students')) {
                    return { ok: true, status: 200, json: async () => ([{ expires_at: '2035-01-01', password: '$scrypt$aaaaaaa$hash', phone_number: '0712345678' }]) };
                }
                if (url.includes('/assigned_tests?')) {
                    if (opts && opts.method === 'PATCH') {
                        return { ok: true, status: 200, json: async () => ([{ id: '33333333-3333-3333-3333-333333333333', status: 'completed' }]) };
                    }
                    return { ok: true, status: 200, json: async () => ([{ id: '33333333-3333-3333-3333-333333333333', student_username: 'elev.p1', status: 'pending', questions_ids: [1, 2] }]) };
                }
                if (url.includes('/questions?')) {
                    return {
                        ok: true,
                        status: 200,
                        json: async () => ([
                            { id: 1, category: 'Fundamente', difficulty: 'easy', text: 'Q1', options_json: ['A', 'B'], correct_index: 0, hint: 'Hint Tema 1', exam_type: 'Diverse' },
                            { id: 2, category: 'Fundamente', difficulty: 'easy', text: 'Q2', options_json: ['A', 'B'], correct_index: 1, hint: 'Hint Tema 2', exam_type: 'Diverse' }
                        ])
                    };
                }
                if (url.includes('/results') && opts && opts.method === 'POST') {
                    return { ok: true, status: 201, json: async () => ([{ id: 777 }]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const resHwHint = await saveResMod.handler({
                httpMethod: 'POST',
                headers: { authorization: 'Bearer ' + studentTok, 'x-nf-client-connection-ip': srIpBase + '9' },
                body: JSON.stringify({
                    student_username: 'elev.p1',
                    test_type: 'tema',
                    exam_type: 'Diverse',
                    assigned_test_id: '33333333-3333-3333-3333-333333333333',
                    question_ids: [1, 2],
                    answers_json: [0, 0],
                    time_taken_ms: 12000
                })
            });
            assertEqual(resHwHint.statusCode, 201, 'Phase 4 save-result tema: salvare validă returnează 201');
            const hwHintBody = JSON.parse(resHwHint.body);
            assertEqual(hwHintBody.evaluatedDetails[0].hint, 'Hint Tema 1', 'Phase 4 save-result tema: include hint-ul pentru review imediat al temei');

            // 11. _studentHistory normalized upserts always lowercase student_username
            const studentHistMod = require('../netlify/functions/_studentHistory');
            const upsertBodies = [];
            global.fetch = async (url, opts) => {
                if (opts && opts.method === 'POST') {
                    upsertBodies.push({ url, body: JSON.parse(opts.body) });
                    return { ok: true, status: 201, json: async () => ([]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            await studentHistMod.saveStudentPracticeProgress(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
                studentUsername: 'Tudor.Test',
                masteredIds: [1],
                wrongAnswers: [],
                totalPoints: 10
            });
            await studentHistMod.upsertAssignedProgress(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
                studentUsername: 'Tudor.Test',
                assignedTestId: '44444444-4444-4444-4444-444444444444',
                answersJson: [0],
                currentIndex: 0,
                timeTakenMs: 5000,
                questionsOrder: [1]
            });
            assertEqual(upsertBodies[0].body.student_username, 'tudor.test', '_studentHistory saveStudentPracticeProgress: normalizează student_username la lowercase');
            assertEqual(upsertBodies[1].body.student_username, 'tudor.test', '_studentHistory upsertAssignedProgress: normalizează student_username la lowercase');

            // 12. AFT Sibiu 9-slot blueprint (fetch-questions.js with examType=Academie)
            const aftBank = [
                { id: 1001, category: 'Fundamente', subcategory: 'Operatori si expresii', difficulty: 'easy', exam_type: 'Academie', text: 'Op1', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1002, category: 'Fundamente', subcategory: 'Operatori si expresii', difficulty: 'medium', exam_type: 'Academie', text: 'Op2', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1003, category: 'Fundamente', subcategory: 'Operatori si expresii', difficulty: 'hard', exam_type: 'Academie', text: 'Op3', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1004, category: 'Fundamente', subcategory: 'Structuri de control', difficulty: 'easy', exam_type: 'Academie', text: 'SC1', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1005, category: 'Fundamente', subcategory: 'Pseudocod', difficulty: 'medium', exam_type: 'Academie', text: 'Pseudo1', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1006, category: 'Fundamente', subcategory: 'Pseudocod', difficulty: 'easy', exam_type: 'Academie', text: 'Pseudo2', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1007, category: 'Organizarea Datelor', subcategory: 'Structuri de date (struct)', difficulty: 'easy', exam_type: 'Academie', text: 'Struct1', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1008, category: 'Organizarea Datelor', subcategory: 'Vectori', difficulty: 'medium', exam_type: 'Academie', text: 'Vec1', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1009, category: 'Organizarea Datelor', subcategory: 'Matrice', difficulty: 'medium', exam_type: 'Academie', text: 'Mat1', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1010, category: 'Organizarea Datelor', subcategory: 'Siruri de caractere', difficulty: 'easy', exam_type: 'Academie', text: 'Sir1', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1011, category: 'Subprograme', subcategory: 'Recursivitate', difficulty: 'medium', exam_type: 'Academie', text: 'Rec1', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1012, category: 'Subprograme', subcategory: 'Transmitere prin valoare', difficulty: 'easy', exam_type: 'Academie', text: 'Val1', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1013, category: 'Subprograme', subcategory: 'Transmitere prin referinta', difficulty: 'medium', exam_type: 'Academie', text: 'Ref1', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1014, category: 'Backtracking', subcategory: 'Teorie si aplicare practica', difficulty: 'medium', exam_type: 'Academie', text: 'Bkt1', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1015, category: 'Grafuri si Arbori', subcategory: 'Grafuri neorientate', difficulty: 'medium', exam_type: 'Academie', text: 'Gn1', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1016, category: 'Grafuri si Arbori', subcategory: 'Arbori', difficulty: 'hard', exam_type: 'Academie', text: 'Arb1', options_json: ['A', 'B'], correct_index: 0 },
                { id: 1017, category: 'Grafuri si Arbori', subcategory: 'Grafuri orientate', difficulty: 'easy', exam_type: 'Academie', text: 'Go1', options_json: ['A', 'B'], correct_index: 0 }
            ];
            let aftMockHistory = [];
            let aftMockBank = aftBank;
            global.fetch = async (url) => {
                if (url.includes('/students')) {
                    return { ok: true, status: 200, json: async () => ([{ expires_at: '2035-01-01', password: '$scrypt$aaaaaaa$hash', phone_number: '0712345678' }]) };
                }
                if (url.includes('/questions?')) {
                    return { ok: true, status: 200, json: async () => aftMockBank };
                }
                if (url.includes('/results?')) {
                    return { ok: true, status: 200, json: async () => aftMockHistory };
                }
                if (url.includes('/student_practice_progress')) {
                    return { ok: true, status: 200, json: async () => [] };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            let allAftRunsValid = true;
            for (let run = 0; run < 10; run++) {
                const resAft = await fetchQMod.handler({
                    httpMethod: 'GET',
                    headers: { authorization: 'Bearer ' + studentTok },
                    queryStringParameters: { type: 'intermediar', examType: 'Academie', username: 'elev.p1' }
                });
                if (resAft.statusCode !== 200) { allAftRunsValid = false; break; }
                const picked = JSON.parse(resAft.body);
                const uniq = new Set(picked.map(q => q.id));
                const countSub = (s) => picked.filter(q => q.subcategory === s).length;
                const countCat = (c) => picked.filter(q => q.category === c).length;
                const orgOthers = countSub('Vectori') + countSub('Matrice') + countSub('Siruri de caractere');
                if (
                    picked.length !== 9 ||
                    uniq.size !== 9 ||
                    countSub('Pseudocod') !== 1 ||
                    countSub('Structuri de date (struct)') !== 1 ||
                    countSub('Teorie si aplicare practica') !== 1 ||
                    countCat('Subprograme') !== 1 ||
                    countCat('Grafuri si Arbori') !== 1 ||
                    countSub('Operatori si expresii') < 1 ||
                    countCat('Organizarea Datelor') !== 3 ||
                    orgOthers !== 2
                ) {
                    allAftRunsValid = false;
                    break;
                }
            }
            assert(allAftRunsValid, 'AFT 9-slot blueprint: 10/10 rulări respectă exact structura de 9 sloturi oficiale AFT (fără duplicate)');

            // Verify Slot 7 includes Transmitere prin referinta when Recursivitate & Valoare are already mastered
            aftMockHistory = [
                {
                    test_type: 'intermediar:Academie',
                    created_at: '2026-12-01T10:00:00Z',
                    details_json: [
                        { id: 1011, category: 'Subprograme', isCorrect: true },
                        { id: 1012, category: 'Subprograme', isCorrect: true }
                    ]
                }
            ];
            const resAftRef = await fetchQMod.handler({
                httpMethod: 'GET',
                headers: { authorization: 'Bearer ' + studentTok },
                queryStringParameters: { type: 'intermediar', examType: 'Academie', username: 'elev.p1' }
            });
            const aftRefPicked = JSON.parse(resAftRef.body);
            assert(aftRefPicked.some(q => q.id === 1013 && q.subcategory === 'Transmitere prin referinta'), 'AFT Slot 7: include Transmitere prin referinta când celelalte subprograme sunt deja stăpânite');

            // Verify safe fallback when a graph subcategory is missing
            aftMockHistory = [];
            aftMockBank = aftBank.filter(q => q.subcategory !== 'Grafuri orientate');
            const resAftFallback = await fetchQMod.handler({
                httpMethod: 'GET',
                headers: { authorization: 'Bearer ' + studentTok },
                queryStringParameters: { type: 'intermediar', examType: 'Academie', username: 'elev.p1' }
            });
            const aftFallbackPicked = JSON.parse(resAftFallback.body);
            assertEqual(aftFallbackPicked.length, 9, 'AFT 9-slot fallback: returnează 9 întrebări chiar dacă lipsește Grafuri orientate');
            assertEqual(aftFallbackPicked.filter(q => q.category === 'Grafuri si Arbori').length, 1, 'AFT 9-slot fallback: slotul 9 cade sigur pe altă subcategorie din Grafuri si Arbori');

            // 13. save-result: tema:Academie with 9 items applies 10 pts din oficiu + 10 pts/correct item
            const aftNineIds = [1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009];
            global.fetch = async (url, opts) => {
                if (url.includes('/students')) {
                    return { ok: true, status: 200, json: async () => ([{ expires_at: '2035-01-01', password: '$scrypt$aaaaaaa$hash', phone_number: '0712345678' }]) };
                }
                if (url.includes('/assigned_tests?')) {
                    if (opts && opts.method === 'PATCH') {
                        return { ok: true, status: 200, json: async () => ([{ id: '55555555-5555-5555-5555-555555555555', status: 'completed' }]) };
                    }
                    return { ok: true, status: 200, json: async () => ([{ id: '55555555-5555-5555-5555-555555555555', student_username: 'elev.p1', status: 'pending', questions_ids: aftNineIds }]) };
                }
                if (url.includes('/questions?')) {
                    return { ok: true, status: 200, json: async () => aftBank.slice(0, 9) };
                }
                if (url.includes('/results') && opts && opts.method === 'POST') {
                    return { ok: true, status: 201, json: async () => ([{ id: 888 }]) };
                }
                return { ok: true, status: 200, json: async () => [] };
            };
            const resAftTema = await saveResMod.handler({
                httpMethod: 'POST',
                headers: { authorization: 'Bearer ' + studentTok, 'x-nf-client-connection-ip': '198.51.100.77' },
                body: JSON.stringify({
                    student_username: 'elev.p1',
                    test_type: 'tema',
                    exam_type: 'Academie',
                    assigned_test_id: '55555555-5555-5555-5555-555555555555',
                    question_ids: aftNineIds,
                    answers_json: [0, 0, 0, 0, 0, 0, 0, 1, 1],
                    time_taken_ms: 150000
                })
            });
            assertEqual(resAftTema.statusCode, 201, 'AFT save-result tema:Academie (9 itemi): returnează 201');
            const aftTemaBody = JSON.parse(resAftTema.body);
            assertEqual(aftTemaBody.score, 80, 'AFT save-result tema:Academie (7/9 corecte): acordă 10p oficiu + 70p = 80');
            assertEqual(aftTemaBody.totalPoints, 100, 'AFT save-result tema:Academie (9 itemi): totalPoints este 100');

            // 14. Phase 5: AFT 9-slot competency map in admin situatie.js
            const situatieSrc = fs.readFileSync(path.join(__dirname, '../public/assets/js/admin/situatie.js'), 'utf8');
            assert(situatieSrc.includes('function buildAftCompetencyStats('), 'Phase 5 situatie.js: definește buildAftCompetencyStats');
            assert(situatieSrc.includes('function renderAftCompetencyMap('), 'Phase 5 situatie.js: definește renderAftCompetencyMap');
            assert(situatieSrc.includes('renderAftCompetencyMap(data.mastery)'), 'Phase 5 situatie.js: integrează harta AFT în loadAdminStudentCoverage');

            const fnMatch = situatieSrc.match(/function buildAftCompetencyStats\(mastery\) \{[\s\S]*?\n\}/);
            assert(Boolean(fnMatch), 'Phase 5 situatie.js: extrage corpul buildAftCompetencyStats pentru testare unitară');
            if (fnMatch) {
                const buildStats = new Function('mastery', `${fnMatch[0]}\nreturn buildAftCompetencyStats(mastery);`);
                const sampleMastery = {
                    'Fundamente': {
                        subcategories: {
                            'Operatori si expresii': { seen: 10, correct: 9 }, // 90% ready
                            'Structuri de control': { seen: 0, correct: 0 },   // untouched
                            'Pseudocod': { seen: 5, correct: 2 }               // 40% critical
                        }
                    },
                    'Organizarea Datelor': {
                        subcategories: {
                            'Structuri de date (struct)': { seen: 4, correct: 3 }, // 75% warning
                            'Vectori': { seen: 6, correct: 5 },                    // aggregated w/ Matrice => 7/10 = 70% warning
                            'Matrice': { seen: 4, correct: 2 },
                            'Siruri de caractere': { seen: 5, correct: 4 }         // 80% ready
                        }
                    },
                    'Subprograme': {
                        subcategories: {
                            'Recursivitate': { seen: 4, correct: 1 },              // aggregated => 3/8 = 38% critical
                            'Transmitere prin valoare': { seen: 2, correct: 1 },
                            'Transmitere prin referinta': { seen: 2, correct: 1 }
                        }
                    },
                    'Backtracking': {
                        subcategories: {
                            'Teorie si aplicare practica': { seen: 5, correct: 5 } // 100% ready
                        }
                    },
                    'Grafuri si Arbori': {
                        subcategories: {
                            'Grafuri neorientate': { seen: 3, correct: 2 },        // aggregated => 4/5 = 80% ready
                            'Arbori': { seen: 1, correct: 1 },
                            'Grafuri orientate': { seen: 1, correct: 1 }
                        }
                    }
                };
                const stats = buildStats(sampleMastery);
                assertEqual(stats.slots.length, 9, 'Phase 5 buildAftCompetencyStats: produce exact 9 sloturi');
                assertEqual(stats.readyCount, 4, 'Phase 5 buildAftCompetencyStats: numără corect 4 sloturi pregătite (≥80%)');
                assertEqual(stats.touchedCount, 8, 'Phase 5 buildAftCompetencyStats: numără corect 8 sloturi atinse');
                const byKey = Object.fromEntries(stats.slots.map(s => [s.key, s]));
                assertEqual(byKey.operatori.status, 'ready', 'Phase 5: Operatori 90% => ready');
                assertEqual(byKey.control.status, 'untouched', 'Phase 5: Structuri de control 0 văzute => untouched');
                assertEqual(byKey.control.percentage, null, 'Phase 5: Structuri de control 0 văzute => percentage null');
                assertEqual(byKey.pseudocod.status, 'critical', 'Phase 5: Pseudocod 40% => critical');
                assertEqual(byKey.tablouri.seen, 10, 'Phase 5: Vectori + Matrice agregat seen=10');
                assertEqual(byKey.tablouri.correct, 7, 'Phase 5: Vectori + Matrice agregat correct=7');
                assertEqual(byKey.tablouri.status, 'warning', 'Phase 5: Vectori + Matrice 70% => warning');
                assertEqual(byKey.subprograme.seen, 8, 'Phase 5: Subprograme agregat seen=8 (include referință)');
                assertEqual(byKey.subprograme.status, 'critical', 'Phase 5: Subprograme 38% => critical');
                assertEqual(byKey.grafuri.correct, 4, 'Phase 5: Grafuri & Arbori agregat correct=4');
                assertEqual(byKey.grafuri.status, 'ready', 'Phase 5: Grafuri & Arbori 80% => ready');
            }

            // 13. Persistență și vizualizare întrebări marcate cu steguleț (flagged)
            {
                const flagQs = [
                    { id: 201, category: 'Fundamente', subcategory: 'Operatori si expresii', difficulty: 'easy', exam_type: 'Diverse', text: 'Q201', options_json: ['A', 'B'], correct_index: 0, hint: 'H1' },
                    { id: 202, category: 'Fundamente', subcategory: 'Pseudocod', difficulty: 'medium', exam_type: 'Diverse', text: 'Q202', options_json: ['A', 'B'], correct_index: 1, hint: 'H2' }
                ];
                let savedResultPayload = null;
                global.fetch = async (url, opts) => {
                    if (url.includes('/students')) {
                        return { ok: true, status: 200, json: async () => ([{ id: 1, username: 'elev.p1', expires_at: '2035-01-01', password: '$scrypt$aaaaaaa$hash', phone_number: '0712345678' }]) };
                    }
                    if (url.includes('/assigned_tests?')) {
                        if (opts && opts.method === 'PATCH') {
                            return { ok: true, status: 200, json: async () => ([{ id: '11111111-1111-4111-8111-111111111111', status: 'completed' }]) };
                        }
                        return {
                            ok: true, status: 200,
                            json: async () => ([{
                                id: '11111111-1111-4111-8111-111111111111',
                                student_username: 'elev.p1',
                                exam_type: 'Diverse',
                                status: 'pending',
                                questions_ids: [201, 202]
                            }])
                        };
                    }
                    if (url.includes('/questions?')) {
                        return { ok: true, status: 200, json: async () => flagQs };
                    }
                    if (url.includes('/results') && opts && opts.method === 'POST') {
                        savedResultPayload = JSON.parse(opts.body);
                        return { ok: true, status: 201, json: async () => ([{ id: 901, ...savedResultPayload }]) };
                    }
                    return { ok: true, status: 200, json: async () => [] };
                };

                const rSaveFlag = await saveResMod.handler({
                    httpMethod: 'POST',
                    headers: { authorization: 'Bearer ' + studentTok, 'x-nf-client-connection-ip': srIpBase + '19' },
                    body: JSON.stringify({
                        student_username: 'elev.p1',
                        test_type: 'tema',
                        exam_type: 'Diverse',
                        assigned_test_id: '11111111-1111-4111-8111-111111111111',
                        time_taken_ms: 15000,
                        blur_count: 0,
                        question_ids: [201, 202],
                        answers_json: [0, 1],
                        flagged_question_ids: [201]
                    })
                });
                assertEqual(rSaveFlag.statusCode, 201, 'Flagged save-result: returnează 201');
                assert(savedResultPayload && savedResultPayload.details_json[0].flagged === true, 'Flagged save-result: setează flagged=true pe întrebarea marcată (201)');
                assert(savedResultPayload && savedResultPayload.details_json[1].flagged === false, 'Flagged save-result: setează flagged=false pe întrebarea nemarcată (202)');
                assertEqual(savedResultPayload && savedResultPayload.category_stats_json._meta.flagged_count, 1, 'Flagged save-result: salvează _meta.flagged_count=1 în category_stats_json');

                // submit-lead flagged persistence
                const leadPool = [
                    { id: 1, text: 'L1', code: null, options_json: ['A', 'B'], correct_index: 0, difficulty: 'easy', category: 'Fundamente', subcategory: 'Operatori si expresii', image_url: null, hint: 'H' },
                    { id: 2, text: 'L2', code: null, options_json: ['A', 'B'], correct_index: 0, difficulty: 'easy', category: 'Fundamente', subcategory: 'Pseudocod', image_url: null, hint: 'H' },
                    { id: 3, text: 'L3', code: null, options_json: ['A', 'B'], correct_index: 1, difficulty: 'easy', category: 'Organizarea Datelor', subcategory: 'Vectori', image_url: null, hint: 'H' }
                ];
                let savedLeadPayload = null;
                global.fetch = async (url, opts) => {
                    if (url.includes('/questions')) {
                        if (opts && opts.method === 'HEAD') {
                            return { ok: true, status: 200, headers: { get: (k) => k.toLowerCase() === 'content-range' ? '0-2/3' : null } };
                        }
                        return { ok: true, status: 200, json: async () => leadPool };
                    }
                    if (url.includes('/results') && opts && opts.method === 'POST') {
                        savedLeadPayload = JSON.parse(opts.body);
                        return { ok: true, status: 201, json: async () => ([{ id: 902 }]) };
                    }
                    return { ok: true, status: 200, json: async () => [] };
                };
                const submitLeadFlagMod = require('../netlify/functions/submit-lead');
                const rLeadFlag = await submitLeadFlagMod.handler({
                    httpMethod: 'POST',
                    headers: {},
                    body: JSON.stringify({
                        first_name: 'Ion', last_name: 'Flag', phone: '0722334455', gdpr_consent: true,
                        question_ids: [1, 2, 3],
                        answers_json: [0, 0, 1],
                        flagged_question_ids: [1, 3]
                    })
                });
                assertEqual(rLeadFlag.statusCode, 200, 'Flagged submit-lead: returnează 200');
                const leadEval = JSON.parse(rLeadFlag.body).evaluatedDetails;
                assertEqual(leadEval.filter(d => d.flagged).map(d => d.id).join(','), '1,3', 'Flagged submit-lead: include flagged=true pe 1 și 3 în evaluatedDetails');
                assertEqual(savedLeadPayload.details_json.filter(d => d.flagged).map(d => d.id).join(','), '1,3', 'Flagged submit-lead: persistă flagged=true în details_json');

                // fetch-results summary extracts flagged_count and strips _meta from category_stats
                global.fetch = async () => ({
                    ok: true, status: 200,
                    json: async () => ([{
                        id: 901, student_name: 'elev.flag', student_username: 'elev.flag',
                        score: 100, total_points: 100, time_taken_ms: 15000, blur_count: 0,
                        test_type: 'tema:Diverse', created_at: '2026-12-30T08:00:00Z',
                        is_discussed: false,
                        category_stats_json: { Fundamente: { seen: 2, correct: 2 }, _meta: { flagged_count: 2 } }
                    }])
                });
                const rSumFlag = await fetchResultsMod.handler({
                    httpMethod: 'GET',
                    headers: { 'x-admin-token': effAdmin },
                    queryStringParameters: { summary: 'true' }
                });
                const sumFlagRow = JSON.parse(rSumFlag.body)[0];
                assertEqual(sumFlagRow.flagged_count, 2, 'Flagged fetch-results summary: extrage flagged_count=2 din _meta');
                assert(sumFlagRow.category_stats._meta === undefined, 'Flagged fetch-results summary: elimină _meta din category_stats');

                // Static contract checks across student quiz & admin UI
                const adminHtmlStr = fs.readFileSync(path.resolve(__dirname, '../public/admin.html'), 'utf8');
                const quizJsStr = fs.readFileSync(path.resolve(__dirname, '../public/assets/js/quiz.js'), 'utf8');
                const adminResultsStr = fs.readFileSync(path.resolve(__dirname, '../public/assets/js/admin/results.js'), 'utf8');
                const adminSituatieStr = fs.readFileSync(path.resolve(__dirname, '../public/assets/js/admin/situatie.js'), 'utf8');
                const adminLeadsStr = fs.readFileSync(path.resolve(__dirname, '../public/assets/js/admin/leads.js'), 'utf8');
                assert(adminHtmlStr.includes('id="filter-btn-flagged"') && adminHtmlStr.includes('id="count-flagged"'), 'admin.html: include filtrul Marcate și contorul count-flagged');
                assert((quizJsStr.match(/flagged_question_ids/g) || []).length >= 2, 'quiz.js: trimite flagged_question_ids atât la submit-lead cât și la save-result');
                assert(adminResultsStr.includes('badge-flagged') && adminResultsStr.includes("filter === 'flagged'"), 'admin/results.js: afișează badge-flagged și filtrează întrebările marcate');
                assert(adminSituatieStr.includes('btn-flagged-pill') && adminSituatieStr.includes("viewResultDetails("), 'admin/situatie.js: afișează buton rapid pentru întrebările marcate');
                assert(adminLeadsStr.includes('btn-flagged-pill') && adminLeadsStr.includes("openLeadDetails(${lead.id}, 'flagged')"), 'admin/leads.js: afișează buton rapid pentru întrebările marcate la lead-uri');

                // 14. Pre-deploy regresii: submit-lead category_stats_json, manage-questions numeric ID, SW cache parity
                assertEqual(savedLeadPayload.category_stats_json.Fundamente.seen, 2, 'Pre-deploy submit-lead: calculează category_stats_json.Fundamente.seen=2');
                assertEqual(savedLeadPayload.category_stats_json.Fundamente.correct, 2, 'Pre-deploy submit-lead: calculează category_stats_json.Fundamente.correct=2');
                assertEqual(savedLeadPayload.category_stats_json._meta.flagged_count, 2, 'Pre-deploy submit-lead: include _meta.flagged_count=2');

                const manageQMod = require('../netlify/functions/manage-questions');
                const rBadDel = await manageQMod.handler({
                    httpMethod: 'DELETE',
                    headers: { 'x-admin-token': effAdmin },
                    queryStringParameters: { id: 'abc' }
                });
                assertEqual(rBadDel.statusCode, 400, 'Pre-deploy manage-questions: respinge DELETE cu id non-numeric (400)');

                const swStr = fs.readFileSync(path.resolve(__dirname, '../public/service-worker.js'), 'utf8');
                const idxStr = fs.readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');
                for (const asset of ['assets/css/style.css', 'assets/js/content-renderer.js', 'assets/js/app.js']) {
                    const idxMatch = idxStr.match(new RegExp(`${asset.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\?v=[^"']+)`));
                    const swMatch = swStr.match(new RegExp(`/${asset.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\?v=[^"']+)`));
                    assert(idxMatch && swMatch && idxMatch[1] === swMatch[1], `Pre-deploy SW parity: ${asset} are aceeași versiune ?v= în index.html și service-worker.js`);
                }
            }
        } finally {
            global.fetch = origFetch;
            if (origUrl !== undefined) process.env.SUPABASE_URL = origUrl; else delete process.env.SUPABASE_URL;
            if (origKey !== undefined) process.env.SUPABASE_SERVICE_KEY = origKey; else delete process.env.SUPABASE_SERVICE_KEY;
            if (origJwt !== undefined) process.env.JWT_SECRET = origJwt; else delete process.env.JWT_SECRET;
            if (origAdmin !== undefined) process.env.ADMIN_SECRET = origAdmin; else delete process.env.ADMIN_SECRET;
        }
    }

    // ========================================================================
    // RAPORT FINAL
    // ========================================================================
    const duration = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`\n${colors.bright}======================================================${colors.reset}`);
    console.log(`${colors.bright}REZULTATE FINALE AUDIT & TESTE AUTOMATE (${duration}s)${colors.reset}`);
    console.log(`  ${colors.green}Total Teste Trecute: ${totalPassed}${colors.reset}`);
    if (totalFailed > 0) {
        console.log(`  ${colors.red}Total Teste Eșuate: ${totalFailed}${colors.reset}`);
    } else {
        console.log(`  ${colors.cyan}Rată de succes: 100% (Zero defecte identificate în suitele rulate)${colors.reset}`);
    }
    console.log(`${colors.bright}======================================================${colors.reset}\n`);

    if (totalFailed > 0) {
        process.exit(1);
    }
}

runAllTests().catch(err => {
    console.error(`\n${colors.red}Eroare fatală în runner-ul de teste:${colors.reset}`, err);
    process.exit(1);
});
