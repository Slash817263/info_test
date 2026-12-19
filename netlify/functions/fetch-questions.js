const utils = require('./_utils');

exports.handler = async function(event, context) {
    const headers = utils.getCorsHeaders(event);

    if (event.httpMethod === 'OPTIONS') {
        return {
            statusCode: 200,
            headers,
            body: ''
        };
    }

    const supabaseUrl = utils.getLiveEnv('SUPABASE_URL', process.env.SUPABASE_URL);
    const supabaseKey = utils.getLiveEnv('SUPABASE_SERVICE_KEY', process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY);

    if (!supabaseUrl || !supabaseKey) {
        return {
            statusCode: 500,
            headers,
            body: JSON.stringify({ error: 'Supabase environment variables are missing.' })
        };
    }

    try {
        const queryParams = event.queryStringParameters || {};
        const hasValidAdminToken = utils.verifyAdminToken(event);
        const isAdminDump = queryParams.admin === 'true';
        if (isAdminDump && !hasValidAdminToken) {
            return utils.createErrorResponse(401, 'Unauthorized: Invalid Admin Token', headers);
        }

        const explicitType = (queryParams.type || '').trim();
        const testType = explicitType || 'initial';
        const examType = queryParams.examType || 'Initial';
        const username = (queryParams.username || '').trim();
        const idsParam = (queryParams.ids || '').trim();

        const decodedStudent = !isAdminDump ? utils.parseJwt(event) : null;
        const isAdmin = hasValidAdminToken && (
            isAdminDump ||
            testType === 'counts' ||
            (!decodedStudent && Boolean(idsParam) && explicitType !== 'initial')
        );

        if (testType === 'counts' && !isAdmin) {
            return utils.createErrorResponse(401, 'Unauthorized: Doar administratorul poate accesa statisticile.', headers);
        }

        let requestedIds = null;

        if (idsParam) {
            const rawIds = idsParam.split(',').map(id => id.trim()).filter(Boolean);
            if (rawIds.length === 0 || !rawIds.every(id => /^\d+$/.test(id))) {
                return utils.createErrorResponse(400, 'Parametrul ids conține valori invalide.', headers);
            }
            requestedIds = rawIds;
        }

        const effectiveUsername = username || (decodedStudent && decodedStudent.username ? decodedStudent.username.trim() : '');

        if (!isAdmin) {
            if (decodedStudent && decodedStudent.username) {
                if (username && decodedStudent.username.toLowerCase() !== username.toLowerCase()) {
                    return utils.createErrorResponse(403, 'Forbidden: Token invalid pentru acest utilizator', headers);
                }
                const isActive = await utils.isStudentSubscriptionActive(supabaseUrl, supabaseKey, decodedStudent.username, decodedStudent.hashPrefix || null);
                if (!isActive) {
                    return {
                        statusCode: 403,
                        headers,
                        body: JSON.stringify({ error: 'Abonamentul tău a expirat. Nu poți accesa întrebări.' })
                    };
                }
            } else {
                // Unauthenticated caller: strictly allow ONLY public initial diagnostic test (random 30 or <=30 explicit type=initial F5 restore)
                if (username) {
                    return utils.createErrorResponse(401, 'Unauthorized: Token expirat sau invalid', headers);
                }
                if (idsParam) {
                    if (explicitType !== 'initial' || !requestedIds || requestedIds.length > 30) {
                        return utils.createErrorResponse(401, 'Unauthorized: Autentificare necesară.', headers);
                    }
                } else if (testType !== 'initial' || examType !== 'Initial') {
                    return utils.createErrorResponse(401, 'Unauthorized: Autentificare necesară.', headers);
                }
            }

            if (effectiveUsername && examType === 'Zilnic' && !idsParam) {
                const checkUrl = `${supabaseUrl}/rest/v1/results?student_username=ilike.${encodeURIComponent(effectiveUsername)}&select=created_at,test_type`;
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
                            body: JSON.stringify({ error: 'Ai susținut deja testul zilnic de astăzi! Revino mâine pentru un nou test.' })
                        };
                    }
                }
            }
        }

        const { fetchAllSupabaseRows } = utils;

        // Optimization 1: Counts query - uses warm-instance metadata cache (60s TTL)
        if (testType === 'counts') {
            const { getQuestionsMeta } = require('./_questionsCache');
            const dataCounts = await getQuestionsMeta(supabaseUrl, supabaseKey);
            const counts = { 'Initial': 0, 'Academie': 0, 'Poli': 0, 'BAC': 0, 'Diverse': 0, total: dataCounts.length };
            dataCounts.forEach(q => {
                const ex = q.exam_type || 'Diverse';
                ['Initial', 'Academie', 'Poli', 'BAC', 'Diverse'].forEach(tab => {
                    if (ex.includes(tab)) counts[tab]++;
                });
            });
            return {
                statusCode: 200,
                headers,
                body: JSON.stringify(counts)
            };
        }

        // Construct targeted Supabase query with full pagination
        let data;
        if (isAdminDump && !requestedIds) {
            data = await fetchAllSupabaseRows(`${supabaseUrl}/rest/v1/questions?select=*&order=id.asc`, supabaseKey);
        } else {
            let queryUrl = `${supabaseUrl}/rest/v1/questions?select=*&order=id.asc`;
            if (requestedIds) {
                queryUrl += `&id=in.(${requestedIds.join(',')})`;
                if (!decodedStudent && !isAdmin) {
                    queryUrl += `&exam_type=ilike.*Initial*`;
                }
            } else if (examType !== 'Toate' && examType !== 'Zilnic') {
                queryUrl += `&exam_type=ilike.*${encodeURIComponent(examType)}*`;
            }
            data = await fetchAllSupabaseRows(queryUrl, supabaseKey);
        }

        // Map database fields to the shape the frontend expects
        let mappedQuestions = data.map(q => {
            let options = q.options_json;
            if (typeof options === 'string') {
                try { options = JSON.parse(options); } catch (e) { options = []; }
            }
            const isInitialTest = (testType === 'initial' || examType === 'Initial') && (!idsParam || !decodedStudent);
            const base = {
                id: q.id,
                difficulty: q.difficulty,
                type: q.type,
                category: q.category || null,
                subcategory: q.subcategory || null,
                text: q.text,
                image_url: q.image_url || null,
                code: q.code,
                hint: (!isAdmin && isInitialTest) ? null : (q.hint || q.explanation || null),
                options: options
            };
            if (isAdmin) {
                base.correct_index = q.correct_index;
            }
            base.exam_type = q.exam_type || 'Initial';
            return base;
        });

        // If full admin dump (without ?ids= subset), return all mapped questions
        if (isAdminDump && !requestedIds) {
            return {
                statusCode: 200,
                headers,
                body: JSON.stringify(mappedQuestions)
            };
        }

        // Double-check category filtering if examType specified and not Diverse
        if (!idsParam) {
            let categoryFiltered = [];
            if (examType === 'Diverse' || examType === 'Zilnic') {
                categoryFiltered = [...mappedQuestions];
            } else {
                categoryFiltered = mappedQuestions.filter(q => (q.exam_type || 'Diverse').includes(examType));
            }
            mappedQuestions = categoryFiltered;
            if (mappedQuestions.length === 0) {
                return {
                    statusCode: 200,
                    headers,
                    body: JSON.stringify([])
                };
            }
        }

        let selectedQuestions = [];

        // Shuffle helper
        const shuffle = (array) => {
            let currentIndex = array.length, randomIndex;
            while (currentIndex != 0) {
                randomIndex = Math.floor(Math.random() * currentIndex);
                currentIndex--;
                [array[currentIndex], array[randomIndex]] = [array[randomIndex], array[currentIndex]];
            }
            return array;
        };

        if (requestedIds) {
            // Restore session with exact validated questions and order
            selectedQuestions = requestedIds.map(id => mappedQuestions.find(q => String(q.id) === String(id))).filter(Boolean);
        } else if (testType === 'intermediar' && effectiveUsername) {
            const { fetchStudentPracticeProgress, buildStudentQuestionStatus } = require('./_studentHistory');
            const encodedUsername = encodeURIComponent(effectiveUsername);
            const resUrl = `${supabaseUrl}/rest/v1/results?or=(student_username.ilike.${encodedUsername},student_name.ilike.${encodedUsername})&test_type=not.like.progress_*&test_type=neq.lead_diagnostic&select=test_type,details_json,answers_json,created_at&order=created_at.asc`;
            const [resultsResponse, practiceProgress] = await Promise.all([
                fetch(resUrl, { headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` } }),
                fetchStudentPracticeProgress(supabaseUrl, supabaseKey, effectiveUsername)
            ]);

            let targetLength = 10;
            let categoryQuotas = {
                'Fundamente': 2,
                'Organizarea Datelor': 3,
                'Subprograme': 2,
                'Backtracking': 1,
                'Grafuri si Arbori': 2
            };

            if (examType === 'Academie') {
                targetLength = 9;
                categoryQuotas['Grafuri si Arbori'] = 1;
            }

            const questionHistory = {};
            const catStats = { 'Fundamente': { t:0, c:0 }, 'Organizarea Datelor': { t:0, c:0 }, 'Subprograme': { t:0, c:0 }, 'Backtracking': { t:0, c:0 }, 'Grafuri si Arbori': { t:0, c:0 } };
            let totalT = 0, totalC = 0;
            let lastTestWrongCats = [];

            const pastResults = resultsResponse.ok ? await resultsResponse.json() : [];
            const { questionStatusMap: coverageAndTestsMap } = buildStudentQuestionStatus([], practiceProgress.row);
            coverageAndTestsMap.forEach((status, qId) => {
                questionHistory[qId] = {
                    isCorrect: !!status.isCorrect,
                    lastSeenIndex: -1
                };
            });
            
            if (Array.isArray(pastResults) && pastResults.length > 0) {
                pastResults.forEach((res, testIdx) => {
                    if (res.test_type && res.test_type.startsWith('progress_')) return;
                    
                    if (res.test_type === 'category_coverage') {
                        const masteredList = Array.isArray(res.details_json) ? res.details_json : [];
                        masteredList.forEach(id => {
                            const qId = Number(id);
                            if (!isNaN(qId)) {
                                questionHistory[qId] = {
                                    isCorrect: true,
                                    lastSeenIndex: testIdx
                                };
                            }
                        });

                        let pWrongs = res.answers_json;
                        if (typeof pWrongs === 'string') {
                            try { pWrongs = JSON.parse(pWrongs); } catch (e) { pWrongs = []; }
                        }
                        if (Array.isArray(pWrongs)) {
                            pWrongs.forEach(item => {
                                if (item && (item.id !== undefined || item.question_id !== undefined)) {
                                    const qId = Number(item.id !== undefined ? item.id : item.question_id);
                                    if (!isNaN(qId) && (!questionHistory[qId] || !questionHistory[qId].isCorrect)) {
                                        questionHistory[qId] = {
                                            isCorrect: false,
                                            lastSeenIndex: testIdx
                                        };
                                    }
                                }
                            });
                        } else if (pWrongs && typeof pWrongs === 'object') {
                            Object.keys(pWrongs).forEach(key => {
                                const qId = Number(key);
                                if (!isNaN(qId) && (!questionHistory[qId] || !questionHistory[qId].isCorrect)) {
                                    questionHistory[qId] = {
                                        isCorrect: false,
                                        lastSeenIndex: testIdx
                                    };
                                }
                            });
                        }
                        return;
                    }
                    
                    let details = res.details_json;
                    if (typeof details === 'string') {
                        try { details = JSON.parse(details); } catch(e) { details = []; }
                    }
                    if (!Array.isArray(details)) details = [];
                    const isLastTest = (testIdx === pastResults.length - 1);
                    
                    details.forEach(d => {
                        if (!d) return;
                        const qId = Number(d.id !== undefined ? d.id : d.number);
                        if (isNaN(qId)) return;

                        const isCor = !!(d.isCorrect === true || d.is_correct === true || d.correct === true || (d.studentAnswer !== null && d.studentAnswer !== undefined && d.correctAnswer !== undefined && d.studentAnswer === d.correctAnswer));

                        questionHistory[qId] = {
                            isCorrect: isCor,
                            lastSeenIndex: testIdx
                        };
                        if (d.category && catStats[d.category]) {
                            catStats[d.category].t++;
                            totalT++;
                            if (isCor) {
                                catStats[d.category].c++;
                                totalC++;
                            } else if (isLastTest) {
                                lastTestWrongCats.push(d.category);
                            }
                        }
                    });
                });
            }

            if (examType === 'Diverse') {
                const overallAcc = totalT > 0 ? (totalC / totalT) : 0;
                
                const catAcc = Object.keys(catStats).map(cat => ({
                    cat, 
                    acc: catStats[cat].t > 0 ? (catStats[cat].c / catStats[cat].t) : 0.5,
                    count: catStats[cat].t
                })).sort((a,b) => b.acc - a.acc); 
                
                for (let weakCat of lastTestWrongCats) {
                    if (categoryQuotas[weakCat]) {
                        const strong = catAcc.find(c => c.cat !== weakCat && categoryQuotas[c.cat] > 1);
                        if (strong) {
                            categoryQuotas[strong.cat]--;
                            categoryQuotas[weakCat]++;
                        }
                    }
                }
                
                // Conform cerinței: dacă scorul e sub 70%, primește doar ușor-mediu (fără greu)
                if (overallAcc < 0.70) {
                    mappedQuestions = mappedQuestions.filter(q => (q.difficulty || 'usor').toLowerCase() !== 'greu' && (q.difficulty || 'easy').toLowerCase() !== 'hard');
                } else if (overallAcc > 0.85) {
                    mappedQuestions = mappedQuestions.filter(q => (q.difficulty || 'mediu').toLowerCase() !== 'usor' && (q.difficulty || 'medium').toLowerCase() !== 'easy');
                }
            }

            function pickCategoryQuestions(catPool, count, useSubcats) {
                if (!catPool || catPool.length === 0 || count <= 0) return [];
                const picked = [];
                
                if (useSubcats) {
                    const subcatGroups = {};
                    catPool.forEach(q => {
                        const sub = q.subcategory || 'Alta';
                        if (!subcatGroups[sub]) subcatGroups[sub] = [];
                        subcatGroups[sub].push(q);
                    });
                    
                    let subcats = Object.keys(subcatGroups);
                    let i = 0;
                    while (picked.length < count && subcats.length > 0) {
                        const sub = subcats[i % subcats.length];
                        const pool = subcatGroups[sub];
                        
                        const unseen = [], wrong = [], correct = [];
                        pool.forEach(q => {
                            const h = questionHistory[Number(q.id)];
                            if (!h) unseen.push(q);
                            else if (!h.isCorrect) wrong.push(q);
                            else correct.push({q, idx: h.lastSeenIndex});
                        });
                        
                        shuffle(unseen); shuffle(wrong);
                        correct.sort((a,b) => a.idx - b.idx);
                        
                        let p = unseen.pop() || wrong.pop() || (correct.length ? correct.shift().q : null);
                        
                        if (p) {
                            picked.push(p);
                            subcatGroups[sub] = pool.filter(x => x.id !== p.id);
                            i++;
                        } else {
                            subcats.splice(i % subcats.length, 1);
                        }
                    }
                } else {
                    const unseen = [], wrong = [], correct = [];
                    catPool.forEach(q => {
                        const h = questionHistory[Number(q.id)];
                        if (!h) unseen.push(q);
                        else if (!h.isCorrect) wrong.push(q);
                        else correct.push({q, idx: h.lastSeenIndex});
                    });
                    shuffle(unseen); shuffle(wrong);
                    correct.sort((a,b) => a.idx - b.idx);
                    while (picked.length < count && unseen.length > 0) picked.push(unseen.pop());
                    while (picked.length < count && wrong.length > 0) picked.push(wrong.pop());
                    while (picked.length < count && correct.length > 0) picked.push(correct.shift().q);
                }
                
                return picked;
            }

            const chosenQuestions = [];
            const pickedIds = new Set();

            const normDiff = (d) => {
                const s = String(d || 'medium').toLowerCase();
                if (s === 'easy' || s === 'usor' || s === 'ușor') return 'easy';
                if (s === 'hard' || s === 'greu') return 'hard';
                return 'medium';
            };

            if (examType === 'Zilnic') {
                // Pedagogical Daily Adaptive Test (10 questions):
                // 1) Up to 4 past WRONG questions (spaced remediation, weakest category & oldest miss first)
                // 2) Up to 4 UNSEEN questions from the student's weakest categories (zone-of-proximal-development difficulty)
                // 3) Remaining slots (2+) from oldest MASTERED questions across categories (spaced retention / interleaving)
                const catAccMap = {};
                Object.keys(catStats).forEach(cat => {
                    catAccMap[cat] = catStats[cat].t > 0 ? (catStats[cat].c / catStats[cat].t) : 0.5;
                });
                const weakestCats = Object.keys(catAccMap).sort((a, b) => catAccMap[a] - catAccMap[b]);
                const catRank = (cat) => {
                    const idx = weakestCats.indexOf(cat);
                    return idx === -1 ? 99 : idx;
                };
                const isAppropriateDifficulty = (q) => {
                    const acc = catAccMap[q.category] !== undefined ? catAccMap[q.category] : 0.5;
                    const diff = normDiff(q.difficulty);
                    if (acc < 0.55) return diff !== 'hard';
                    if (acc > 0.80) return diff !== 'easy';
                    return true;
                };

                // Bucket 1: Past wrong questions (up to 4)
                const wrongPool = mappedQuestions
                    .filter(q => {
                        const h = questionHistory[Number(q.id)];
                        return h && !h.isCorrect;
                    })
                    .sort((a, b) => {
                        const rankDiff = catRank(a.category) - catRank(b.category);
                        if (rankDiff !== 0) return rankDiff;
                        return (questionHistory[Number(a.id)].lastSeenIndex || 0) - (questionHistory[Number(b.id)].lastSeenIndex || 0);
                    });

                for (const q of wrongPool) {
                    if (chosenQuestions.length >= 4) break;
                    if (!pickedIds.has(Number(q.id))) {
                        chosenQuestions.push(q);
                        pickedIds.add(Number(q.id));
                    }
                }

                // Bucket 2: Unseen questions from weakest categories with ZPD difficulty (up to 4)
                const targetAfterWeak = Math.min(targetLength, chosenQuestions.length + 4);
                const unseenByCat = {};
                weakestCats.forEach(c => { unseenByCat[c] = []; });
                mappedQuestions.forEach(q => {
                    const id = Number(q.id);
                    if (pickedIds.has(id) || questionHistory[id]) return;
                    if (!unseenByCat[q.category]) unseenByCat[q.category] = [];
                    unseenByCat[q.category].push(q);
                });
                Object.values(unseenByCat).forEach(arr => shuffle(arr));

                // Round-robin across truly weak categories (< 70%) first with ZPD difficulty,
                // then remaining categories, and only as a last resort relax ZPD difficulty.
                const priorityCats = weakestCats.filter(c => catAccMap[c] < 0.70);
                const otherCats = weakestCats.filter(c => catAccMap[c] >= 0.70);
                const stages = [
                    { cats: priorityCats, enforceZpd: true },
                    { cats: otherCats, enforceZpd: true },
                    { cats: priorityCats, enforceZpd: false },
                    { cats: otherCats, enforceZpd: false }
                ];
                for (const stage of stages) {
                    if (stage.cats.length === 0 || chosenQuestions.length >= targetAfterWeak) continue;
                    let addedInLoop = true;
                    while (addedInLoop && chosenQuestions.length < targetAfterWeak) {
                        addedInLoop = false;
                        for (const cat of stage.cats) {
                            if (chosenQuestions.length >= targetAfterWeak) break;
                            const pool = unseenByCat[cat] || [];
                            const pickIdx = stage.enforceZpd
                                ? pool.findIndex(q => !pickedIds.has(Number(q.id)) && isAppropriateDifficulty(q))
                                : pool.findIndex(q => !pickedIds.has(Number(q.id)));
                            if (pickIdx !== -1) {
                                const [pickedQ] = pool.splice(pickIdx, 1);
                                chosenQuestions.push(pickedQ);
                                pickedIds.add(Number(pickedQ.id));
                                addedInLoop = true;
                            }
                        }
                    }
                }

                // Bucket 3: Spaced retention / interleaving from oldest mastered questions (2+ slots)
                if (chosenQuestions.length < targetLength) {
                    const masteredPool = mappedQuestions
                        .filter(q => {
                            const id = Number(q.id);
                            const h = questionHistory[id];
                            return !pickedIds.has(id) && h && h.isCorrect;
                        })
                        .sort((a, b) => (questionHistory[Number(a.id)].lastSeenIndex || 0) - (questionHistory[Number(b.id)].lastSeenIndex || 0));

                    const usedRetentionCats = new Set();
                    for (const q of masteredPool) {
                        if (chosenQuestions.length >= targetLength) break;
                        if (!usedRetentionCats.has(q.category)) {
                            chosenQuestions.push(q);
                            pickedIds.add(Number(q.id));
                            usedRetentionCats.add(q.category);
                        }
                    }
                }

                // Fill any remaining slots cleanly (unseen -> wrong -> oldest mastered)
                if (chosenQuestions.length < targetLength) {
                    const remainingPool = mappedQuestions.filter(q => !pickedIds.has(Number(q.id)));
                    const extraPicked = pickCategoryQuestions(remainingPool, targetLength - chosenQuestions.length, false);
                    extraPicked.forEach(q => {
                        chosenQuestions.push(q);
                        pickedIds.add(Number(q.id));
                    });
                }

                selectedQuestions = chosenQuestions.slice(0, targetLength);
            } else if (examType === 'Academie') {
                // Official AFT Sibiu 9-slot exam blueprint:
                // 1. Operatori si expresii
                // 2. Operatori si expresii (75%) / Structuri de control (25%)
                // 3. Pseudocod
                // 4. Structuri de date (struct)
                // 5. Vectori / Matrice (50/50)
                // 6. Siruri de caractere (75%) / complementary Vectori or Matrice (25%)
                // 7. Subprograme (all subcategories, including Recursivitate, Valoare, Referinta)
                // 8. Backtracking :: Teorie si aplicare practica
                // 9. Grafuri si Arbori (Grafuri neorientate / Arbori / Grafuri orientate)
                const pickOneForSlot = (pool, preferredDiff) => {
                    const available = pool.filter(q => !pickedIds.has(Number(q.id)));
                    if (available.length === 0) return null;

                    const unseen = [], wrong = [], correct = [];
                    available.forEach(q => {
                        const h = questionHistory[Number(q.id)];
                        if (!h) unseen.push(q);
                        else if (!h.isCorrect) wrong.push(q);
                        else correct.push({ q, idx: h.lastSeenIndex });
                    });
                    correct.sort((a, b) => a.idx - b.idx);

                    const buckets = [
                        { items: unseen, isSorted: false },
                        { items: wrong, isSorted: false },
                        { items: correct.map(x => x.q), isSorted: true }
                    ];

                    for (const bucket of buckets) {
                        if (bucket.items.length === 0) continue;
                        const matching = bucket.items.filter(q => normDiff(q.difficulty) === preferredDiff);
                        const source = matching.length > 0 ? matching : bucket.items;
                        if (bucket.isSorted) {
                            return source[0];
                        }
                        const copy = [...source];
                        shuffle(copy);
                        return copy[0];
                    }
                    return null;
                };

                const orgSlot5 = Math.random() < 0.5 ? 'Vectori' : 'Matrice';
                const orgSlot6 = Math.random() < 0.75 ? 'Siruri de caractere' : (orgSlot5 === 'Vectori' ? 'Matrice' : 'Vectori');
                const slot2Subcats = Math.random() < 0.75 ? ['Operatori si expresii'] : ['Structuri de control', 'Operatori si expresii'];
                const graphSubcats = shuffle(['Grafuri neorientate', 'Arbori', 'Grafuri orientate']);

                const aftSlots = [
                    { subcategories: ['Operatori si expresii'], fallbackCategory: 'Fundamente' },
                    { subcategories: slot2Subcats, fallbackCategory: 'Fundamente' },
                    { subcategories: ['Pseudocod'], fallbackCategory: 'Fundamente' },
                    { subcategories: ['Structuri de date (struct)'], fallbackCategory: 'Organizarea Datelor' },
                    { subcategories: [orgSlot5], fallbackCategory: 'Organizarea Datelor' },
                    { subcategories: [orgSlot6], fallbackCategory: 'Organizarea Datelor' },
                    { subcategories: null, category: 'Subprograme', fallbackCategory: 'Subprograme' },
                    { subcategories: ['Teorie si aplicare practica'], fallbackCategory: 'Backtracking' },
                    { subcategories: [graphSubcats[0]], fallbackCategory: 'Grafuri si Arbori' }
                ];

                const diffTargets = shuffle(['easy', 'easy', 'easy', 'medium', 'medium', 'medium', 'medium', 'medium', 'hard']);

                for (let i = 0; i < aftSlots.length; i++) {
                    const slot = aftSlots[i];
                    const primaryPool = slot.subcategories
                        ? mappedQuestions.filter(q => slot.subcategories.includes(q.subcategory))
                        : mappedQuestions.filter(q => q.category === slot.category);
                    let picked = pickOneForSlot(primaryPool, diffTargets[i]);
                    if (!picked) {
                        const fallbackPool = mappedQuestions.filter(q => q.category === slot.fallbackCategory);
                        picked = pickOneForSlot(fallbackPool, diffTargets[i]);
                    }
                    if (picked) {
                        chosenQuestions.push(picked);
                        pickedIds.add(Number(picked.id));
                    }
                }

                if (chosenQuestions.length < targetLength) {
                    const remainingPool = mappedQuestions.filter(q => !pickedIds.has(Number(q.id)));
                    const extraPicked = pickCategoryQuestions(remainingPool, targetLength - chosenQuestions.length, false);
                    extraPicked.forEach(q => {
                        chosenQuestions.push(q);
                        pickedIds.add(Number(q.id));
                    });
                }

                selectedQuestions = chosenQuestions.slice(0, targetLength);
            } else {
                const useSubcats = (examType !== 'Diverse');

                for (const [catName, quota] of Object.entries(categoryQuotas)) {
                    const catPool = mappedQuestions.filter(q => q.category === catName && !pickedIds.has(Number(q.id)));
                    const catPicked = pickCategoryQuestions(catPool, quota, useSubcats);
                    catPicked.forEach(q => {
                        chosenQuestions.push(q);
                        pickedIds.add(Number(q.id));
                    });
                }

                if (chosenQuestions.length < targetLength) {
                    const remainingPool = mappedQuestions.filter(q => !pickedIds.has(Number(q.id)));
                    const extraNeeded = targetLength - chosenQuestions.length;
                    const extraPicked = pickCategoryQuestions(remainingPool, extraNeeded, false);
                    extraPicked.forEach(q => {
                        chosenQuestions.push(q);
                        pickedIds.add(Number(q.id));
                    });
                }

                shuffle(chosenQuestions);
                selectedQuestions = chosenQuestions.slice(0, targetLength);
            }
        } else {
            // initial test -> max 30 questions randomly selected
            let pool = shuffle([...mappedQuestions]);
            if (pool.length > 30) pool = pool.slice(0, 30);
            selectedQuestions = pool;
        }

        // Sort selected questions by difficulty (easy -> medium -> hard) ONLY when not restoring explicit ?ids=... order
        // (except when legacySort=true is requested for pre-Phase-1 in-progress assigned tests)
        if (!idsParam || queryParams.legacySort === 'true') {
            const diffWeight = { 'easy': 1, 'medium': 2, 'hard': 3 };
            const getWeight = q => diffWeight[q.difficulty || 'medium'] || 2;
            selectedQuestions.sort((a, b) => getWeight(a) - getWeight(b));
        }

        return {
            statusCode: 200,
            headers,
            body: JSON.stringify(selectedQuestions)
        };
    } catch (error) {
        console.error('Error fetching questions:', error);
        return {
            statusCode: 500,
            headers,
            body: JSON.stringify({ error: 'Internal Server Error' })
        };
    }
};
