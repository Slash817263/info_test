const jwt = require('jsonwebtoken');

const { CANONICAL_TAXONOMY } = require('./_taxonomy');
const {
    fetchStudentPracticeProgress,
    saveStudentPracticeProgress,
    buildStudentQuestionStatus,
    parseJsonSafe
} = require('./_studentHistory');

async function getTotalQuestionsCount(supabaseUrl, supabaseKey) {
    try {
        const res = await fetch(`${supabaseUrl}/rest/v1/questions?select=id`, {
            method: 'HEAD',
            headers: {
                'apikey': supabaseKey,
                'Authorization': `Bearer ${supabaseKey}`,
                'Prefer': 'count=exact'
            }
        });
        const range = res.headers && res.headers.get ? res.headers.get('content-range') : '';
        if (range && range.includes('/')) {
            const total = parseInt(range.split('/')[1], 10);
            if (!isNaN(total) && total > 0) return total;
        }
    } catch (e) {
        console.warn('getTotalQuestionsCount fallback:', e);
    }
    return 1684;
}

exports.handler = async function(event, context) {
    const utils = require('./_utils');
    const headers = utils.getCorsHeaders(event);

    if (event.httpMethod === 'OPTIONS') {
        return { statusCode: 200, headers, body: '' };
    }

    const supabaseUrl = utils.getLiveEnv('SUPABASE_URL', process.env.SUPABASE_URL);
    const supabaseKey = utils.getLiveEnv('SUPABASE_SERVICE_KEY', process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY);

    if (!supabaseUrl || !supabaseKey) {
        return { statusCode: 500, headers, body: JSON.stringify({ error: 'Supabase environment variables missing.' }) };
    }

    // Helper: Authenticate request (Admin or Student JWT)
    const isAdmin = utils.verifyAdminToken(event);

    let authUser = null;
    const decoded = utils.parseJwt(event);
    if (decoded && decoded.username) {
        authUser = decoded.username;
    }

    const method = event.httpMethod;

    try {
        if (method === 'GET') {
            const params = event.queryStringParameters || {};
            const action = params.action || 'get_coverage';
            const studentUsername = params.student_username || authUser;

            if (!studentUsername) {
                return { statusCode: 400, headers, body: JSON.stringify({ error: 'student_username is required.' }) };
            }

            // Must be admin or the student themselves
            if (!isAdmin && (!authUser || authUser.toLowerCase() !== studentUsername.toLowerCase())) {
                return { statusCode: 403, headers, body: JSON.stringify({ error: 'Unauthorized.' }) };
            }

            // Permitem vizualizarea progresului și pentru conturile expirate
            // (blocăm accesul la teste noi din fetch-questions, dar dashboard-ul este vizibil)

            const { fetchAllSupabaseRows } = require('./_utils');

            if (action !== 'get_coverage' && action !== 'get_session_questions' && action !== 'get_student_practice_details') {
                return { statusCode: 400, headers, body: JSON.stringify({ error: 'Invalid GET action.' }) };
            }

            if (action === 'get_session_questions' && !params.category) {
                return { statusCode: 400, headers, body: JSON.stringify({ error: 'Category is required for practice session.' }) };
            }

            // 1. Fetch ONLY the columns needed for this action (eliminates 95% payload over-fetching on get_coverage)
            let questionsUrl = '';
            if (action === 'get_coverage') {
                questionsUrl = `${supabaseUrl}/rest/v1/questions?select=id,category,subcategory`;
            } else if (action === 'get_session_questions') {
                questionsUrl = `${supabaseUrl}/rest/v1/questions?select=id,category,subcategory,difficulty,type,text,code,options_json,image_url&category=eq.${encodeURIComponent(params.category)}`;
                if (params.subcategory && params.subcategory !== 'all') {
                    questionsUrl += `&subcategory=eq.${encodeURIComponent(params.subcategory)}`;
                }
            } else {
                questionsUrl = `${supabaseUrl}/rest/v1/questions?select=id,category,subcategory,difficulty,type,text,code,options_json,image_url,hint,correct_index`;
                if (params.category && params.category !== 'all') {
                    questionsUrl += `&category=eq.${encodeURIComponent(params.category)}`;
                }
            }

            const includeCoverage = params.source !== 'tests' && params.include_coverage !== 'false';
            const encodedUser = encodeURIComponent(studentUsername);
            const histResUrl = `${supabaseUrl}/rest/v1/results?or=(student_username.ilike.${encodedUser},student_name.ilike.${encodedUser})&test_type=not.like.progress_*&test_type=neq.lead_diagnostic&select=id,test_type,details_json,answers_json,created_at&order=created_at.asc`;

            const { getQuestionsMeta } = require('./_questionsCache');
            const [allQuestions, practiceProgress, pastTests] = await Promise.all([
                action === 'get_coverage'
                    ? getQuestionsMeta(supabaseUrl, supabaseKey)
                    : fetchAllSupabaseRows(questionsUrl, supabaseKey),
                includeCoverage ? fetchStudentPracticeProgress(supabaseUrl, supabaseKey, studentUsername) : Promise.resolve({ row: null }),
                fetchAllSupabaseRows(histResUrl, supabaseKey)
            ]);

            const { masteredSet, wrongSet, questionStatusMap } = buildStudentQuestionStatus(
                pastTests,
                practiceProgress ? practiceProgress.row : null,
                { includeCoverage }
            );

            // 3. Scan pending assigned tests for this student only if explicitly requested (e.g. from admin triage picker)
            // SECURITY: only admins may see pending homework questions (they carry correct_index + hint).
            const includeAssigned = isAdmin && params.include_assigned === 'true';
            if (includeAssigned) {
                try {
                    const assignedRes = await fetch(`${supabaseUrl}/rest/v1/assigned_tests?student_username=ilike.${encodedUser}&status=eq.pending&select=questions_ids`, {
                        headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
                    });
                    if (assignedRes.ok) {
                        const pendingTests = await assignedRes.json();
                        for (const pt of pendingTests) {
                            let qIds = pt.questions_ids;
                            if (typeof qIds === 'string') {
                                try { qIds = JSON.parse(qIds); } catch (e) { qIds = []; }
                            }
                            if (Array.isArray(qIds)) {
                                for (const id of qIds) {
                                    const qNum = Number(id);
                                    if (!isNaN(qNum) && !questionStatusMap.has(qNum)) {
                                        questionStatusMap.set(qNum, { isCorrect: null, isAssigned: true, studentAnswer: null });
                                    }
                                }
                            }
                        }
                    }
                } catch (err) {
                    console.error('Error fetching pending assigned tests in manage-practice:', err);
                }
            }

            if (action === 'get_student_practice_details') {
                const requestedCategory = params.category || 'all';
                // Only return questions that the student has actually encountered/answered/assigned
                let targetQuestions = allQuestions.filter(q => questionStatusMap.has(Number(q.id)));
                if (requestedCategory && requestedCategory !== 'all') {
                    targetQuestions = targetQuestions.filter(q => q.category === requestedCategory);
                }

                // Sort: wrong questions first, then assigned, then correct ones
                targetQuestions.sort((a, b) => {
                    const stA = questionStatusMap.get(Number(a.id)) || {};
                    const stB = questionStatusMap.get(Number(b.id)) || {};
                    const rankA = stA.isCorrect ? 3 : (stA.isAssigned ? 2 : 1);
                    const rankB = stB.isCorrect ? 3 : (stB.isAssigned ? 2 : 1);
                    if (rankA === rankB) return a.id - b.id;
                    return rankA - rankB;
                });

                const details = targetQuestions.map((q, idx) => {
                    const status = questionStatusMap.get(Number(q.id));
                    let opts = q.options_json;
                    if (typeof opts === 'string') {
                        try { opts = JSON.parse(opts); } catch (e) { opts = []; }
                    }
                    const isAssigned = status ? !!status.isAssigned : false;
                    const isCor = status ? !!status.isCorrect : false;
                    // Defense in depth: never expose the answer key of unanswered homework to a student.
                    const hideKey = isAssigned && !isAdmin;
                    const stAns = (status && status.studentAnswer !== null && status.studentAnswer !== undefined) 
                        ? status.studentAnswer 
                        : (isCor ? q.correct_index : null);

                    return {
                        number: idx + 1,
                        id: q.id,
                        text: q.text,
                        code: q.code,
                        options: opts,
                        studentAnswer: stAns,
                        correctAnswer: hideKey ? null : q.correct_index,
                        isCorrect: isCor,
                        isAssigned: isAssigned,
                        status: isAssigned ? 'ASIGNAT' : (isCor ? 'CORECT' : 'GRESIT'),
                        difficulty: q.difficulty,
                        category: q.category,
                        subcategory: q.subcategory,
                        image_url: q.image_url,
                        hint: hideKey ? null : q.hint
                    };
                });

                const totalMastered = details.filter(d => d.isCorrect).length;
                const totalAssigned = details.filter(d => d.isAssigned).length;
                const totalWrong = details.filter(d => !d.isCorrect && !d.isAssigned).length;

                return {
                    statusCode: 200,
                    headers,
                    body: JSON.stringify({
                        student_username: studentUsername,
                        category: requestedCategory,
                        total_encountered: details.length,
                        total_mastered: totalMastered,
                        total_assigned: totalAssigned,
                        total_wrong: totalWrong,
                        details: details
                    })
                };
            }

            if (action === 'get_coverage') {
                // Calculate category and subcategory stats
                const categoryStats = [];
                let globalTotal = allQuestions.length;
                let globalMastered = 0;

                for (const [catName, subcats] of Object.entries(CANONICAL_TAXONOMY)) {
                    const catQuestions = allQuestions.filter(q => q.category === catName);
                    const catTotal = catQuestions.length;
                    const catMastered = catQuestions.filter(q => masteredSet.has(Number(q.id))).length;
                    const catPercent = catTotal > 0 ? Math.round((catMastered / catTotal) * 100) : 0;
                    globalMastered += catMastered;

                    const subcatList = subcats.map(subName => {
                        const subQuestions = catQuestions.filter(q => q.subcategory === subName);
                        const subTotal = subQuestions.length;
                        const subMastered = subQuestions.filter(q => masteredSet.has(Number(q.id))).length;
                        const subPercent = subTotal > 0 ? Math.round((subMastered / subTotal) * 100) : 0;
                        return {
                            subcategory: subName,
                            total: subTotal,
                            mastered: subMastered,
                            percent: subPercent
                        };
                    });

                    categoryStats.push({
                        category: catName,
                        total: catTotal,
                        mastered: catMastered,
                        percent: catPercent,
                        subcategories: subcatList
                    });
                }

                const overallPercent = globalTotal > 0 ? Math.round((masteredSet.size / globalTotal) * 100) : 0;

                return {
                    statusCode: 200,
                    headers,
                    body: JSON.stringify({
                        student_username: studentUsername,
                        overall_percent: overallPercent,
                        total_mastered: masteredSet.size,
                        total_questions: globalTotal,
                        categories: categoryStats,
                        mastered_ids: Array.from(masteredSet)
                    })
                };

            } else if (action === 'get_session_questions') {
                if (!isAdmin && studentUsername) {
                    const { isStudentSubscriptionActive } = require('./_utils.js');
                    const isActive = await isStudentSubscriptionActive(supabaseUrl, supabaseKey, studentUsername, (decoded && decoded.hashPrefix) || null);
                    if (!isActive) {
                        return { statusCode: 403, headers, body: JSON.stringify({ error: 'Subscription expired.' }) };
                    }
                }

                const category = params.category;
                const subcategory = params.subcategory;

                if (!category) {
                    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Category is required for practice session.' }) };
                }

                let filtered = allQuestions.filter(q => q.category === category);
                if (subcategory && subcategory !== 'all') {
                    filtered = filtered.filter(q => q.subcategory === subcategory);
                }

                if (filtered.length === 0) {
                    return { statusCode: 200, headers, body: JSON.stringify({ questions: [], all_mastered: false }) };
                }

                // Helper shuffle
                const shuffle = (arr) => {
                    const res = [...arr];
                    for (let i = res.length - 1; i > 0; i--) {
                        const j = Math.floor(Math.random() * (i + 1));
                        [res[i], res[j]] = [res[j], res[i]];
                    }
                    return res;
                };

                // Split into 3 main groups:
                // 1. Unattempted (new)
                // 2. Previously Wrong (failed in past tests/sessions, not yet mastered)
                // 3. Already Mastered (solved correctly on first attempt)
                const unattempted = filtered.filter(q => !masteredSet.has(Number(q.id)) && !wrongSet.has(Number(q.id)));
                const previouslyWrong = filtered.filter(q => wrongSet.has(Number(q.id)) && !masteredSet.has(Number(q.id)));
                const alreadyMastered = filtered.filter(q => masteredSet.has(Number(q.id)));

                // Subdivide by difficulty within each group:
                // Easy
                const unattemptedEasy = unattempted.filter(q => q.difficulty === 'easy');
                const wrongEasy = previouslyWrong.filter(q => q.difficulty === 'easy');
                const masteredEasy = alreadyMastered.filter(q => q.difficulty === 'easy');

                // Medium (default if unspecified)
                const unattemptedMedium = unattempted.filter(q => q.difficulty === 'medium' || !q.difficulty);
                const wrongMedium = previouslyWrong.filter(q => q.difficulty === 'medium' || !q.difficulty);
                const masteredMedium = alreadyMastered.filter(q => q.difficulty === 'medium' || !q.difficulty);

                // Hard
                const unattemptedHard = unattempted.filter(q => q.difficulty === 'hard');
                const wrongHard = previouslyWrong.filter(q => q.difficulty === 'hard');
                const masteredHard = alreadyMastered.filter(q => q.difficulty === 'hard');

                // Ordering logic (prioritize difficulty over mastery state):
                // 1. Ușoare noi
                // 2. Ușoare greșite anterior
                // 3. Medii noi
                // 4. Medii greșite anterior
                // 5. Grele noi
                // 6. Grele greșite anterior
                // 7. Ușoare deja rezolvate (fallback)
                // 8. Medii deja rezolvate (fallback)
                // 9. Grele deja rezolvate (fallback)
                const sessionPool = [
                    // EASY
                    ...shuffle(unattemptedEasy),
                    ...shuffle(wrongEasy),
                    // MEDIUM
                    ...shuffle(unattemptedMedium),
                    ...shuffle(wrongMedium),
                    // HARD
                    ...shuffle(unattemptedHard),
                    ...shuffle(wrongHard),
                    // MASTERED (FALLBACKS)
                    ...shuffle(masteredEasy),
                    ...shuffle(masteredMedium),
                    ...shuffle(masteredHard)
                ];

                const allMastered = unattempted.length === 0 && previouslyWrong.length === 0;

                // Map questions (hide correct_index from client initially)
                const safeQuestions = sessionPool.map(q => {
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
                        text: q.text,
                        code: q.code,
                        image_url: q.image_url,
                        options: opts
                    };
                });

                return {
                    statusCode: 200,
                    headers,
                    body: JSON.stringify({
                        category,
                        subcategory: subcategory || 'all',
                        total_available: filtered.length,
                        unmastered_count: unattempted.length + previouslyWrong.length,
                        all_mastered: allMastered,
                        questions: safeQuestions
                    })
                };
            }

            return { statusCode: 400, headers, body: JSON.stringify({ error: 'Invalid GET action.' }) };

        } else if (method === 'POST') {
            const body = JSON.parse(event.body || '{}');
            const action = body.action;

            if (action === 'check_answer') {
                if (!isAdmin && !authUser) {
                    return { statusCode: 401, headers, body: JSON.stringify({ error: 'Autentificare necesară.' }) };
                }

                const { question_id, selected_index, student_username } = body;
                if (question_id === undefined || selected_index === undefined) {
                    return { statusCode: 400, headers, body: JSON.stringify({ error: 'question_id and selected_index are required.' }) };
                }

                const qNum = parseInt(question_id, 10);
                const sIdx = parseInt(selected_index, 10);
                if (isNaN(qNum) || isNaN(sIdx) || qNum <= 0 || sIdx < 0) {
                    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Parametrii question_id și selected_index trebuie să fie numere întregi valide.' }) };
                }

                // Enforce student ownership: non-admins can only verify/record answers for their own account
                const targetStudent = isAdmin ? (student_username || authUser) : authUser;
                if (!isAdmin && student_username && student_username.trim().toLowerCase() !== authUser.toLowerCase()) {
                    return { statusCode: 403, headers, body: JSON.stringify({ error: 'Forbidden: Nu poți trimite răspunsuri pentru un alt elev.' }) };
                }

                // Verify student subscription
                if (!isAdmin && targetStudent) {
                    const { isStudentSubscriptionActive } = require('./_utils.js');
                    const isActive = await isStudentSubscriptionActive(supabaseUrl, supabaseKey, targetStudent, (decoded && decoded.hashPrefix) || null);
                    if (!isActive) {
                        return { statusCode: 403, headers, body: JSON.stringify({ error: 'Abonamentul tău a expirat. Nu poți accesa întrebări de antrenament.' }) };
                    }
                }

                const qRes = await fetch(`${supabaseUrl}/rest/v1/questions?id=eq.${qNum}&select=id,correct_index,hint`, {
                    headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
                });
                if (!qRes.ok) throw new Error(await qRes.text());
                const qData = await qRes.json();
                if (!qData || qData.length === 0) {
                    return { statusCode: 404, headers, body: JSON.stringify({ error: 'Question not found.' }) };
                }

                const q = qData[0];
                const isCorrect = sIdx === Number(q.correct_index);

                // Auto-record answer (mastered or wrong) in student_practice_progress (with legacy fallback)
                if (targetStudent) {
                    try {
                        const practiceProgress = await fetchStudentPracticeProgress(supabaseUrl, supabaseKey, targetStudent);
                        const existingRow = practiceProgress.row;

                        let wrongList = existingRow && Array.isArray(existingRow.raw_wrong_answers)
                            ? [...existingRow.raw_wrong_answers]
                            : [];
                        let masteredList = existingRow && Array.isArray(existingRow.mastered_ids)
                            ? [...existingRow.mastered_ids]
                            : [];

                        if (isCorrect) {
                            if (!masteredList.map(Number).includes(qNum)) {
                                masteredList.push(qNum);
                            }
                            wrongList = wrongList.filter(item => Number(item.id || item.question_id) !== qNum);
                        } else {
                            const exIdx = wrongList.findIndex(item => Number(item.id || item.question_id) === qNum);
                            const wrongEntry = {
                                id: qNum,
                                studentAnswer: sIdx,
                                updated_at: new Date().toISOString()
                            };
                            if (exIdx >= 0) {
                                wrongList[exIdx] = wrongEntry;
                            } else {
                                wrongList.push(wrongEntry);
                            }
                        }

                        const totalQCount = (existingRow && existingRow.total_points > 0)
                            ? existingRow.total_points
                            : await getTotalQuestionsCount(supabaseUrl, supabaseKey);

                        await saveStudentPracticeProgress(supabaseUrl, supabaseKey, {
                            studentUsername: targetStudent,
                            masteredIds: masteredList,
                            wrongAnswers: wrongList,
                            totalPoints: totalQCount,
                            legacyRowId: practiceProgress.legacyRowId
                        });
                    } catch (err) {
                        console.error('Error auto-recording practice answer:', err);
                    }
                }

                return {
                    statusCode: 200,
                    headers,
                    body: JSON.stringify({
                        question_id: q.id,
                        is_correct: isCorrect,
                        correct_index: q.correct_index,
                        hint: q.hint || null
                    })
                };

            } else if (action === 'sync_coverage') {
                const { student_username, newly_mastered_ids, wrong_answers } = body;
                if (!student_username || !Array.isArray(newly_mastered_ids)) {
                    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Invalid payload for sync_coverage.' }) };
                }

                if (!isAdmin && (!authUser || authUser.toLowerCase() !== student_username.toLowerCase())) {
                    return { statusCode: 403, headers, body: JSON.stringify({ error: 'Unauthorized.' }) };
                }

                const practiceProgress = await fetchStudentPracticeProgress(supabaseUrl, supabaseKey, student_username);
                const existingRow = practiceProgress.row;

                let wrongList = existingRow && Array.isArray(existingRow.raw_wrong_answers)
                    ? [...existingRow.raw_wrong_answers]
                    : [];
                const alreadyMastered = new Set(((existingRow && existingRow.mastered_ids) || []).map(Number));

                // Merge wrong_answers if passed (ignore unverified client newly_mastered_ids for non-admins;
                // real-time server verification in check_answer already persists every newly mastered question)
                if (Array.isArray(wrong_answers)) {
                    wrong_answers.forEach(w => {
                        if (!w) return;
                        const qId = Number(w.id || w.question_id);
                        if (!Number.isInteger(qId) || qId <= 0) return;
                        // Never downgrade a question the server already verified as mastered
                        // (older cached clients used to send stale wrong answers on exit).
                        if (alreadyMastered.has(qId)) return;
                        const sAns = w.studentAnswer !== undefined ? w.studentAnswer : w.selected_index;
                        const exIdx = wrongList.findIndex(item => Number(item.id || item.question_id) === qId);
                        const entry = { id: qId, studentAnswer: sAns, updated_at: new Date().toISOString() };
                        if (exIdx >= 0) {
                            wrongList[exIdx] = entry;
                        } else {
                            wrongList.push(entry);
                        }
                    });
                }

                const currentSet = new Set((existingRow && existingRow.mastered_ids) || []);
                if (isAdmin) {
                    newly_mastered_ids.forEach(id => {
                        const qId = Number(id);
                        if (Number.isInteger(qId) && qId > 0) {
                            currentSet.add(qId);
                            wrongList = wrongList.filter(item => Number(item.id || item.question_id) !== qId);
                        }
                    });
                }
                const updatedList = Array.from(currentSet);
                const totalQCount = (existingRow && existingRow.total_points > 0)
                    ? existingRow.total_points
                    : await getTotalQuestionsCount(supabaseUrl, supabaseKey);

                await saveStudentPracticeProgress(supabaseUrl, supabaseKey, {
                    studentUsername: student_username,
                    masteredIds: updatedList,
                    wrongAnswers: wrongList,
                    totalPoints: totalQCount,
                    legacyRowId: practiceProgress.legacyRowId
                });

                return {
                    statusCode: 200,
                    headers,
                    body: JSON.stringify({
                        success: true,
                        total_mastered: updatedList.length
                    })
                };
            }

            return { statusCode: 400, headers, body: JSON.stringify({ error: 'Invalid POST action.' }) };
        }

        return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method Not Allowed' }) };

    } catch (err) {
        console.error('Error in manage-practice:', err);
        return {
            statusCode: 500,
            headers,
            body: JSON.stringify({ error: 'Internal Server Error' })
        };
    }
};
