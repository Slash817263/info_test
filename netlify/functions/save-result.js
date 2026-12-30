const utils = require('./_utils');
const { deleteAssignedProgress } = require('./_studentHistory');

let rateLimitCache = {};
const RATE_LIMIT_MS = 60000;
const MAX_SUBMITS_PER_MIN = 5;

exports.handler = async function(event, context) {
    const headers = utils.getCorsHeaders(event);

    if (event.httpMethod === 'OPTIONS') {
        return { statusCode: 200, headers, body: '' };
    }

    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method Not Allowed' }) };
    }

    const ip = utils.getClientIp(event);
    if (!utils.checkRateLimit(rateLimitCache, ip, RATE_LIMIT_MS, MAX_SUBMITS_PER_MIN).allowed) {
        return { statusCode: 429, headers, body: JSON.stringify({ error: 'Prea multe teste trimise. Te rugăm să aștepți.' }) };
    }

    const supabaseUrl = utils.getLiveEnv('SUPABASE_URL', process.env.SUPABASE_URL);
    const supabaseKey = utils.getLiveEnv('SUPABASE_SERVICE_KEY', process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY);

    if (!supabaseUrl || !supabaseKey) {
        return { statusCode: 500, headers, body: JSON.stringify({ error: 'Supabase environment variables are missing.' }) };
    }

    // Verify JWT
    const authHeader = (event.headers && (event.headers.authorization || event.headers.Authorization)) || '';
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'Token lipsa' }) };
    }
    const jwtSecret = utils.getLiveEnv('JWT_SECRET', process.env.JWT_SECRET);
    if (!jwtSecret) {
        return { statusCode: 500, headers, body: JSON.stringify({ error: 'Configurare server incompletă (JWT_SECRET lipsă)' }) };
    }
    const decoded = utils.parseJwt(event);
    if (!decoded) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'Token invalid sau expirat' }) };
    }

    try {
        const body = JSON.parse(event.body || '{}');
        const {
            student_username,
            student_id,
            test_type,
            exam_type,
            time_taken_ms,
            blur_count,
            answers_json,
            question_ids,
            flagged_question_ids,
            assigned_test_id
        } = body;

        const flaggedIdSet = new Set(
            (Array.isArray(flagged_question_ids) ? flagged_question_ids : [])
                .map(id => Number(id))
                .filter(n => Number.isInteger(n) && n > 0)
        );

        if (!student_username || time_taken_ms === undefined || !answers_json || !question_ids) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({ error: 'Missing required fields in request body.' })
            };
        }

        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const isAssigned = !!(test_type === 'tema' || (assigned_test_id && typeof assigned_test_id === 'string' && uuidRegex.test(assigned_test_id)));

        // Anti-cheat: prevent impossibly fast submissions only for timed live exams (initial, etc.)
        // Assigned homework tests (teme) are untimed and completed at the student's own pace.
        if (!isAssigned) {
            const minTimeAllowed = Math.max(2000, question_ids.length * 400);
            if (time_taken_ms < minTimeAllowed && answers_json.some(a => a !== null)) {
                // Only block if they actually answered something super fast. If they submitted an empty test, let it pass (they get 0).
                return {
                    statusCode: 400,
                    headers,
                    body: JSON.stringify({ error: 'Timpul de rezolvare este nerealist de mic. Ești sigur că nu ești un bot? 🤖' })
                };
            }
        }

        if ((decoded.username || '').toLowerCase() !== (student_username || '').toLowerCase()) {
            return {
                statusCode: 403,
                headers,
                body: JSON.stringify({ error: 'Forbidden: Username mismatch cu token-ul de autentificare.' })
            };
        }

        if (!Array.isArray(answers_json) || !Array.isArray(question_ids) || answers_json.length !== question_ids.length) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({ error: 'Invalid answers payload format or length mismatch.' })
            };
        }

        if (new Set(question_ids).size !== question_ids.length) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({ error: 'Duplicate question IDs are not allowed.' })
            };
        }

        const allIdsValid = question_ids.every(id => {
            const num = Number(id);
            return Number.isInteger(num) && num > 0;
        });
        if (!allIdsValid) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({ error: 'Toate ID-urile întrebărilor trebuie să fie numere întregi pozitive.' })
            };
        }

        const { isStudentSubscriptionActive } = require('./_utils.js');
        const isActive = await isStudentSubscriptionActive(supabaseUrl, supabaseKey, student_username, decoded.hashPrefix || null);
        if (!isActive) {
            return {
                statusCode: 403,
                headers,
                body: JSON.stringify({ error: 'Abonamentul tău a expirat. Nu poți salva acest test.' })
            };
        }

        // Assigned homework: the assignment must exist, belong to THIS student, still be pending,
        // and the submitted question set must exactly match the one assigned by the teacher.
        if (isAssigned) {
            if (!assigned_test_id || typeof assigned_test_id !== 'string' || !uuidRegex.test(assigned_test_id)) {
                return { statusCode: 400, headers, body: JSON.stringify({ error: 'Tema trimisă nu are un identificator valid.' }) };
            }
            const checkRes = await fetch(`${supabaseUrl}/rest/v1/assigned_tests?id=eq.${assigned_test_id}&select=id,student_username,status,questions_ids`, {
                headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
            });
            if (!checkRes.ok) {
                throw new Error(`Failed to verify assigned test: ${checkRes.status}`);
            }
            const checkData = await checkRes.json();
            const assignedRow = checkData[0];
            if (!assignedRow) {
                return { statusCode: 404, headers, body: JSON.stringify({ error: 'Tema nu mai există. Reîncarcă pagina.' }) };
            }
            if ((assignedRow.student_username || '').trim().toLowerCase() !== (decoded.username || '').trim().toLowerCase()) {
                return { statusCode: 403, headers, body: JSON.stringify({ error: 'Această temă nu îți aparține.' }) };
            }
            if (assignedRow.status === 'completed') {
                return {
                    statusCode: 400,
                    headers,
                    body: JSON.stringify({ error: 'Această temă a fost deja finalizată și trimisă.' })
                };
            }
            let assignedIds = assignedRow.questions_ids;
            if (typeof assignedIds === 'string') {
                try { assignedIds = JSON.parse(assignedIds); } catch (e) { assignedIds = []; }
            }
            const assignedSet = new Set((Array.isArray(assignedIds) ? assignedIds : []).map(Number));
            const submittedSet = new Set(question_ids.map(Number));
            const allInAssigned = question_ids.every(id => assignedSet.has(Number(id)));
            if (!allInAssigned) {
                return {
                    statusCode: 409,
                    headers,
                    body: JSON.stringify({ error: 'Tema a fost modificată de profesor între timp. Reîncarcă pagina și reia tema.' })
                };
            }
            if (assignedSet.size !== submittedSet.size) {
                const missingAssignedIds = Array.from(assignedSet).filter(id => !submittedSet.has(id));
                const liveCheckRes = await fetch(`${supabaseUrl}/rest/v1/questions?id=in.(${missingAssignedIds.join(',')})&select=id`, {
                    headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
                });
                const liveMissing = liveCheckRes.ok ? await liveCheckRes.json() : missingAssignedIds;
                if (Array.isArray(liveMissing) && liveMissing.length > 0) {
                    return {
                        statusCode: 409,
                        headers,
                        body: JSON.stringify({ error: 'Tema a fost modificată de profesor între timp. Reîncarcă pagina și reia tema.' })
                    };
                }
            }
        }

        // Fetch the questions from Supabase to evaluate answers server-side
        const idsString = question_ids.map(id => parseInt(id, 10)).join(',');
        const qResponse = await fetch(`${supabaseUrl}/rest/v1/questions?id=in.(${idsString})`, {
            headers: {
                'apikey': supabaseKey,
                'Authorization': `Bearer ${supabaseKey}`
            }
        });

        if (!qResponse.ok) {
            throw new Error(`Failed to fetch questions for evaluation.`);
        }
        
        const fetchedQuestions = await qResponse.json();
        const questionsMap = {};
        fetchedQuestions.forEach(q => questionsMap[q.id] = q);

        // Every submitted ID must correspond to a real question (no padding with non-existent IDs).
        if (fetchedQuestions.length !== question_ids.length) {
            return { statusCode: 400, headers, body: JSON.stringify({ error: 'Setul de întrebări conține ID-uri inexistente.' }) };
        }

        const pointsMap = { easy: 1, medium: 2, hard: 3 };
        let serverScore = 0;
        let serverMaxPoints = 100;
        const totalQuestions = question_ids.length;

        // Determine calculation mode
        let dinOficiu = 0;
        let ptsPerQuestion = 0;

        const isAcademieExam = String(exam_type || '').toLowerCase() === 'academie' || String(test_type || '').toLowerCase().includes('academie');
        if (isAcademieExam && totalQuestions === 9) {
            dinOficiu = 10;
            ptsPerQuestion = 10;
        } else {
            dinOficiu = 0;
            ptsPerQuestion = totalQuestions > 0 ? (100 / totalQuestions) : 0;
        }

        serverScore = dinOficiu;
        serverMaxPoints = 100;
        let earnedXp = 0;
        const serverDetails = [];
        const difficultyStats = { easy: {c:0, t:0}, medium: {c:0, t:0}, hard: {c:0, t:0} };
        const categoryStatsJson = {};

        const finalExamType = exam_type || (test_type === 'initial' ? 'Initial' : 'Diverse');
        let finalTestType = 'initial';
        if (exam_type === 'Zilnic' || (test_type && test_type.toLowerCase().includes('zilnic'))) {
            finalTestType = 'intermediar:Zilnic';
        } else if (isAssigned || test_type === 'tema' || (test_type && test_type.startsWith('tema'))) {
            finalTestType = (finalExamType && finalExamType !== 'Initial') ? `tema:${finalExamType}` : 'tema';
        } else if (test_type === 'intermediar' || (test_type && test_type.startsWith('intermediar'))) {
            finalTestType = `intermediar:${finalExamType}`;
        } else {
            finalTestType = 'initial';
        }

        // Live (non-homework) exams: enforce the exact shape produced by fetch-questions so a client
        // cannot shrink the test to a few hand-picked questions (e.g. 1 question => grade 10).
        if (!isAssigned) {
            const examTag = finalTestType === 'initial' ? 'Initial' : (finalTestType.split(':')[1] || '');
            let expectedLength;
            if (finalTestType === 'initial') {
                let initialPool = 20;
                try {
                    const countRes = await fetch(`${supabaseUrl}/rest/v1/questions?select=id&exam_type=ilike.*Initial*`, {
                        method: 'HEAD',
                        headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}`, 'Prefer': 'count=exact' }
                    });
                    const range = countRes.headers && countRes.headers.get ? countRes.headers.get('content-range') : '';
                    const total = range && range.includes('/') ? parseInt(range.split('/')[1], 10) : NaN;
                    if (!isNaN(total) && total > 0) initialPool = total;
                } catch (e) {
                    console.warn('[save-result] Initial pool count fallback:', e);
                }
                expectedLength = Math.min(20, initialPool);
            } else if (finalTestType === 'intermediar:Academie') {
                expectedLength = 9;
            } else {
                expectedLength = 10;
            }

            if (question_ids.length !== expectedLength) {
                return { statusCode: 400, headers, body: JSON.stringify({ error: `Testul trebuie să conțină exact ${expectedLength} întrebări.` }) };
            }

            const needsTag = examTag && examTag !== 'Diverse' && examTag !== 'Zilnic';
            if (needsTag && !fetchedQuestions.every(q => String(q.exam_type || '').includes(examTag))) {
                return { statusCode: 400, headers, body: JSON.stringify({ error: 'Setul de întrebări nu corespunde tipului de examen.' }) };
            }
        }

        if (finalTestType === 'intermediar:Zilnic') {
            const checkUrl = `${supabaseUrl}/rest/v1/results?student_username=ilike.${encodeURIComponent(student_username)}&select=created_at,test_type`;
            const checkRes = await fetch(checkUrl, {
                headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
            });
            if (checkRes.ok) {
                const existing = await checkRes.json();
                const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' });
                const todayStr = formatter.format(new Date());
                const alreadyDone = existing.some(e => {
                    if (!e.created_at || !e.test_type) return false;
                    const t = e.test_type.toLowerCase();
                    return t.includes('zilnic') && formatter.format(new Date(e.created_at)) === todayStr;
                });
                if (alreadyDone) {
                    return {
                        statusCode: 400,
                        headers,
                        body: JSON.stringify({ error: 'Ai efectuat deja testul zilnic pentru astăzi!' })
                    };
                }
            }
        }
        const isIntermediate = finalTestType.startsWith('intermediar');
        let flaggedCount = 0;

        for (let i = 0; i < question_ids.length; i++) {
            const qId = question_ids[i];
            const q = questionsMap[qId];
            if (!q) continue;

            const studentAns = answers_json[i];
            const isCorrect = (studentAns !== null && studentAns !== undefined && studentAns !== '') && (Number(studentAns) === Number(q.correct_index));
            
            const diff = (q.difficulty || 'easy').toLowerCase();
            if (!difficultyStats[diff]) {
                difficultyStats[diff] = { c: 0, t: 0 };
            }
            difficultyStats[diff].t += 1;
            
            if (isCorrect) {
                serverScore += ptsPerQuestion;
                difficultyStats[diff].c += 1;
                earnedXp += 10;
            }

            let opts = q.options_json;
            if (typeof opts === 'string') {
                try { opts = JSON.parse(opts); } catch(e) {}
            }

            const catKey = q.category || 'Diverse';
            if (!categoryStatsJson[catKey]) categoryStatsJson[catKey] = { seen: 0, correct: 0 };
            categoryStatsJson[catKey].seen += 1;
            if (isCorrect) {
                categoryStatsJson[catKey].correct += 1;
            }

            const isFlagged = flaggedIdSet.has(Number(q.id));
            if (isFlagged) flaggedCount += 1;

            serverDetails.push({
                number: i + 1,
                id: q.id,
                category: q.category || 'Diverse',
                subcategory: q.subcategory || null,
                exam_type: q.exam_type || finalExamType,
                difficulty: q.difficulty || 'medium',
                text: q.text,
                code: q.code || null,
                image_url: q.image_url || null,
                isCorrect: isCorrect,
                studentAnswer: studentAns,
                correctAnswer: q.correct_index,
                options: opts,
                hint: (isIntermediate || isAssigned) ? (q.hint || q.explanation || null) : null,
                assigned_test_id: isAssigned ? assigned_test_id : null,
                flagged: isFlagged
            });
        }

        if (flaggedCount > 0) {
            categoryStatsJson._meta = { flagged_count: flaggedCount };
        }

        serverScore = Math.min(Math.round(serverScore), 100);

        const insertData = {
            student_name: student_username, // Fallback for old schema compatibility
            student_username: student_username,
            score: serverScore,
            total_points: serverMaxPoints,
            time_taken_ms: (isAssigned || finalTestType === 'tema') ? 0 : time_taken_ms,
            test_type: finalTestType,
            blur_count: (isAssigned || finalTestType === 'tema') ? 0 : Math.max(0, Math.min(1000, parseInt(blur_count, 10) || 0)),
            answers_json: answers_json,
            details_json: serverDetails,
            category_stats_json: categoryStatsJson,
            assigned_test_id: isAssigned ? assigned_test_id : null
        };

        // Atomically claim the homework (pending -> completed) BEFORE inserting the result, so two
        // concurrent submissions (double-click / retry) can never both be recorded.
        let claimedAssignment = false;
        if (isAssigned) {
            const claimRes = await fetch(`${supabaseUrl}/rest/v1/assigned_tests?id=eq.${assigned_test_id}&status=neq.completed`, {
                method: 'PATCH',
                headers: {
                    'apikey': supabaseKey,
                    'Authorization': `Bearer ${supabaseKey}`,
                    'Content-Type': 'application/json',
                    'Prefer': 'return=representation'
                },
                body: JSON.stringify({ status: 'completed' })
            });
            if (!claimRes.ok) {
                throw new Error(`Failed to claim assigned test: ${claimRes.status} - ${await claimRes.text()}`);
            }
            const claimed = await claimRes.json();
            if (!Array.isArray(claimed) || claimed.length === 0) {
                return { statusCode: 400, headers, body: JSON.stringify({ error: 'Această temă a fost deja finalizată și trimisă.' }) };
            }
            claimedAssignment = true;
        }

        let response = await fetch(`${supabaseUrl}/rest/v1/results`, {
            method: 'POST',
            headers: {
                'apikey': supabaseKey,
                'Authorization': `Bearer ${supabaseKey}`,
                'Content-Type': 'application/json',
                'Prefer': 'return=representation'
            },
            body: JSON.stringify(insertData)
        });

        if (!response.ok) {
            const firstErr = await response.text();
            if (/category_stats_json|assigned_test_id|column/i.test(firstErr)) {
                const { category_stats_json, assigned_test_id: _aid, ...legacyInsertData } = insertData;
                response = await fetch(`${supabaseUrl}/rest/v1/results`, {
                    method: 'POST',
                    headers: {
                        'apikey': supabaseKey,
                        'Authorization': `Bearer ${supabaseKey}`,
                        'Content-Type': 'application/json',
                        'Prefer': 'return=representation'
                    },
                    body: JSON.stringify(legacyInsertData)
                });
            } else {
                if (claimedAssignment) {
                    await fetch(`${supabaseUrl}/rest/v1/assigned_tests?id=eq.${assigned_test_id}`, {
                        method: 'PATCH',
                        headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}`, 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
                        body: JSON.stringify({ status: 'pending' })
                    }).catch(e => console.error('[save-result] Rollback of assigned test claim failed:', e));
                }
                throw new Error(`Supabase insert failed: ${response.status} - ${firstErr}`);
            }
        }

        if (!response.ok) {
            const errorText = await response.text();
            if (claimedAssignment) {
                // Roll back the claim so the student can resubmit.
                await fetch(`${supabaseUrl}/rest/v1/assigned_tests?id=eq.${assigned_test_id}`, {
                    method: 'PATCH',
                    headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}`, 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
                    body: JSON.stringify({ status: 'pending' })
                }).catch(e => console.error('[save-result] Rollback of assigned test claim failed:', e));
            }
            throw new Error(`Supabase insert failed: ${response.status} - ${errorText}`);
        }

        const data = await response.json();

        // Get student phone
        let studentPhone = '';
        const stdRes = await fetch(`${supabaseUrl}/rest/v1/students?username=ilike.${encodeURIComponent(student_username)}&select=phone_number`, {
            headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
        });
        
        if (stdRes.ok) {
            const stdData = await stdRes.json();
            if (stdData.length > 0) {
                studentPhone = stdData[0].phone_number || '';
            }
        }

        // Trigger automatic email report delivery ONLY for introductory/initial test
        if (finalTestType === 'initial' || finalTestType.startsWith('initial')) {
            try {
                const emailHandler = require('./send-report-email.js').handler;
                await emailHandler({
                    httpMethod: 'POST',
                    headers: { 
                        origin: headers['Access-Control-Allow-Origin'],
                        'x-internal-secret': utils.getLiveEnv('INTERNAL_API_SECRET', process.env.INTERNAL_API_SECRET || '')
                    },
                    body: JSON.stringify({
                        student_name: student_username,
                        phone: studentPhone,
                        score: serverScore,
                        total_points: serverMaxPoints,
                        time_taken_ms: time_taken_ms,
                        blur_count: insertData.blur_count,
                        details: serverDetails,
                        stats: difficultyStats
                    })
                }, {});
                console.log(`[save-result] Email report dispatched successfully for initial test (${student_username})`);
            } catch (e) {
                console.error('[save-result] Error invoking send-report-email:', e);
            }
        }

        // Assigned test already marked completed atomically above; just clean up temporary progress.
        if (claimedAssignment) {
            // Clean up temporary intermediate progress row for this assigned test (both normalized & legacy)
            await deleteAssignedProgress(supabaseUrl, supabaseKey, { assignedTestId: assigned_test_id });
        }

        const clientDetails = serverDetails;

        // Return the evaluated details back to the client so they can show the results page
        return {
            statusCode: 201,
            headers,
            body: JSON.stringify({ 
                success: true, 
                data: data,
                evaluatedDetails: clientDetails,
                score: serverScore,
                totalPoints: serverMaxPoints,
                earned_xp: earnedXp,
                stats: difficultyStats
            })
        };
    } catch (error) {
        console.error('Error saving result:', error);
        return {
            statusCode: 500,
            headers,
            body: JSON.stringify({ error: 'Internal Server Error' })
        };
    }
};
