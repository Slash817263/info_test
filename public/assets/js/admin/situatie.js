/* ==================== SITUATIE ELEVI & ASIGNARI ==================== */

async function loadAssignedTests() {
    try {
        const asRes = await fetchWithToken(`${API_ASSIGNED_TESTS}?status=pending`);
        if (asRes.ok) {
            assignedTestsData = await asRes.json();
        }
    } catch (e) {
        console.error('Error loading assigned tests:', e);
    }
}

async function loadSituatie(force = false) {
    const loadingEl = document.getElementById('loading-situatie-students');
    const gridEl = document.getElementById('situatie-students-grid');
    if (loadingEl) loadingEl.style.display = 'flex';
    if (gridEl) gridEl.style.display = 'none';
    try {
        await Promise.all([
            loadStudents(),
            loadResults(),
            loadAssignedTests()
        ]);

        renderSituatieGrid();
    } catch (err) {
        console.error(err);
        showToast('Eroare la încărcarea situației', true);
    } finally {
        if (loadingEl) loadingEl.style.display = 'none';
        if (gridEl) gridEl.style.display = 'grid';
    }
}

function formatRoPlural(count, singular, plural) {
    const c = Number(count) || 0;
    return c === 1 ? `1 ${singular}` : `${c} ${plural}`;
}


window.setSituatieFilter = function(filter) {
    currentSituatieFilter = filter || 'all';
    document.querySelectorAll('.situatie-filter-pill').forEach(pill => {
        pill.classList.toggle('active', pill.dataset.filter === currentSituatieFilter);
    });
    renderSituatieGrid();
};

function renderSituatieGrid() {
    const grid = document.getElementById('situatie-students-grid');
    if (!grid) return;
    grid.innerHTML = '';

    const searchInput = document.getElementById('search-situatie-student');
    const searchVal = searchInput ? searchInput.value.toLowerCase().trim() : '';

    // 1. Pre-index results & pending homework into Maps in O(R + A) instead of O(S * R)
    const resultsByUser = new Map();
    for (const r of (resultsData || [])) {
        if (r.test_type === 'category_coverage' || r.test_type === 'lead_diagnostic') continue;
        const u = (r.student_username || '').toLowerCase().trim();
        const n = (r.student_name || '').toLowerCase().trim();
        if (u) {
            if (!resultsByUser.has(u)) resultsByUser.set(u, []);
            resultsByUser.get(u).push(r);
        }
        if (n && n !== u) {
            if (!resultsByUser.has(n)) resultsByUser.set(n, []);
            resultsByUser.get(n).push(r);
        }
    }

    const pendingByUser = new Map();
    for (const t of (assignedTestsData || [])) {
        if (t.status !== 'pending') continue;
        const u = (t.student_username || '').toLowerCase().trim();
        if (!u) continue;
        if (!pendingByUser.has(u)) pendingByUser.set(u, []);
        pendingByUser.get(u).push(t);
    }

    const nowMs = Date.now();

    // Compute stats & risk score for all students in O(S + R)
    const allStudentsWithRisk = (studentsData || []).map(student => {
        const studentUserLower = (student.username || '').toLowerCase().trim();

        // Student results
        const studentResults = (resultsByUser.get(studentUserLower) || [])
            .slice()
            .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

        // Pending and Overdue Homework
        const pendingTests = pendingByUser.get(studentUserLower) || [];
        const overdueTests = pendingTests.filter(t => t.deadline && new Date(t.deadline).getTime() < nowMs);

        let riskScore = 0;
        let riskReasons = [];

        // Inactivity rule
        if (studentResults.length > 0) {
            const lastActive = new Date(studentResults[studentResults.length - 1].created_at);
            const daysInactive = Math.floor((new Date() - lastActive) / (1000 * 60 * 60 * 24));
            if (daysInactive >= 14) {
                riskScore += 30;
                riskReasons.push('💤 Inactiv > 14 zile');
            } else if (daysInactive >= 7) {
                riskScore += 15;
                riskReasons.push('💤 Inactiv > 7 zile');
            }
        } else {
            riskScore += 15;
            riskReasons.push('💤 Niciun test susținut');
        }

        // Homework rule with proper Romanian grammar
        if (overdueTests.length > 0) {
            riskScore += 25;
            riskReasons.push(`⏰ ${formatRoPlural(overdueTests.length, 'temă depășită', 'teme depășite')}`);
        } else if (pendingTests.length > 0) {
            riskScore += 10;
            riskReasons.push(`⏳ ${formatRoPlural(pendingTests.length, 'temă restantă', 'teme restante')}`);
        }

        // Category stats & accuracy
        const catStats = {};
        let lastTestAcc = null;

        if (studentResults.length > 0) {
            const lastR = studentResults[studentResults.length - 1];
            if (lastR && lastR.total_points > 0) {
                lastTestAcc = lastR.score / lastR.total_points;
            }
        }

        studentResults.forEach((r) => {
            if (r.category_stats && typeof r.category_stats === 'object') {
                for (const [cat, st] of Object.entries(r.category_stats)) {
                    if (!catStats[cat]) catStats[cat] = { seen: 0, correct: 0 };
                    catStats[cat].seen += (st.seen || 0);
                    catStats[cat].correct += (st.correct || 0);
                }
                return;
            }
            let details = r.details_json;
            if (!details) return;
            if (typeof details === 'string') try { details = JSON.parse(details); } catch(e){ details = []; }
            (details || []).forEach(d => {
                if (d && d.category) {
                    if (!catStats[d.category]) catStats[d.category] = { seen: 0, correct: 0 };
                    catStats[d.category].seen++;
                    if (d.isCorrect) catStats[d.category].correct++;
                }
            });
        });

        let weakCats = [];
        for (const cat in catStats) {
            if (catStats[cat].seen >= 5) {
                const acc = catStats[cat].correct / catStats[cat].seen;
                if (acc <= 0.3) weakCats.push(cat);
            }
        }

        if (weakCats.length > 0) {
            riskScore += 25;
            riskReasons.push(`📉 Slab (<30%): ${weakCats.slice(0, 2).join(', ')}`);
        }

        if (lastTestAcc !== null && lastTestAcc <= 0.4) {
            riskScore += 20;
            riskReasons.push('📉 Scor scăzut la ultimul test');
        }

        // Average score
        let avgScoreNum = null;
        if (studentResults.length > 0) {
            const sumPct = studentResults.reduce((acc, r) => acc + (r.score / (r.total_points || 1)) * 100, 0);
            avgScoreNum = Math.round(sumPct / studentResults.length);
        }

        return {
            ...student,
            doneTestsCount: studentResults.length,
            pendingTestsCount: pendingTests.length,
            overdueTestsCount: overdueTests.length,
            avgScoreNum,
            riskScore: Math.min(riskScore, 100),
            riskReasons
        };
    });

    // Sort by risk descending, then by tests count descending
    allStudentsWithRisk.sort((a, b) => {
        if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore;
        return b.doneTestsCount - a.doneTestsCount;
    });

    // 2. Global counts for filter pills
    const totalCount = allStudentsWithRisk.length;
    const attentionCount = allStudentsWithRisk.filter(s => s.riskScore >= 40).length;
    const normalCount = allStudentsWithRisk.filter(s => s.riskScore < 40).length;

    const countAllEl = document.getElementById('situatie-count-all');
    if (countAllEl) countAllEl.textContent = totalCount;
    const countAttentionEl = document.getElementById('situatie-count-attention');
    if (countAttentionEl) countAttentionEl.textContent = attentionCount;
    const countNormalEl = document.getElementById('situatie-count-normal');
    if (countNormalEl) countNormalEl.textContent = normalCount;

    // 3. Triage Executive Banner
    const triageContainer = document.getElementById('situatie-triage-container');
    if (triageContainer) {
        if (attentionCount > 0 && !searchVal) {
            triageContainer.style.display = 'block';
            const atRiskStudents = allStudentsWithRisk.filter(s => s.riskScore >= 40);
            const previewNames = atRiskStudents.slice(0, 4).map(s => escapeHtml(s.username)).join(', ');
            const extraCount = atRiskStudents.length > 4 ? ` și încă ${atRiskStudents.length - 4}` : '';

            triageContainer.innerHTML = `
                <div class="situatie-triage-alert-banner">
                    <div class="situatie-triage-info">
                        <div class="situatie-triage-icon">🚨</div>
                        <div>
                            <div class="situatie-triage-title">
                                ${formatRoPlural(attentionCount, 'elev necesită', 'elevi necesită')} atenție urgentă astăzi
                            </div>
                            <div class="situatie-triage-sub">
                                Teme depășite, inactivitate prelungită sau dificultăți de asimilare (${previewNames}${extraCount})
                            </div>
                        </div>
                    </div>
                    <button type="button" class="btn btn-secondary" onclick="setSituatieFilter('attention')" style="padding: 7px 14px; font-size: 12px; font-weight: 700; background: rgba(245, 158, 11, 0.2); border-color: rgba(245, 158, 11, 0.6); color: #fef08a; white-space: nowrap; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                        <span>🔍</span> Filtrează Doar Elevii cu Risc (${attentionCount})
                    </button>
                </div>
            `;
        } else {
            triageContainer.style.display = 'none';
        }
    }

    // 4. Filter list by search and active category filter
    let visibleStudents = allStudentsWithRisk;

    if (currentSituatieFilter === 'attention') {
        visibleStudents = visibleStudents.filter(s => s.riskScore >= 40);
    } else if (currentSituatieFilter === 'normal') {
        visibleStudents = visibleStudents.filter(s => s.riskScore < 40);
    }

    if (searchVal) {
        visibleStudents = visibleStudents.filter(s => {
            const u = (s.username || '').toLowerCase();
            const fn = (s.full_name || s.name || '').toLowerCase();
            return u.includes(searchVal) || fn.includes(searchVal);
        });
    }

    if (visibleStudents.length === 0) {
        grid.innerHTML = `
            <div style="grid-column: 1 / -1; text-align: center; padding: 40px 20px; color: var(--text-secondary);">
                <div style="font-size: 36px; margin-bottom: 8px;">🔍</div>
                <div style="font-size: 15px; font-weight: 600; color: #fff; margin-bottom: 4px;">Niciun elev găsit</div>
                <p style="font-size: 13px; margin: 0;">Nu există elevi care să corespundă criteriilor selectate.</p>
            </div>
        `;
        return;
    }

    // 5. Render modern cards
    visibleStudents.forEach(student => {
        const card = document.createElement('div');
        const isCritical = student.riskScore >= 70;
        const isModerate = student.riskScore >= 40 && !isCritical;
        
        card.className = `student-situatie-card ${isCritical ? 'risk-critical' : (isModerate ? 'risk-moderate' : '')}`;
        card.onclick = () => openSituatieDetail(student.username);

        // Avatar styling
        let avatarClass = 'avatar-purple';
        if (isCritical) avatarClass = 'avatar-red';
        else if (isModerate) avatarClass = 'avatar-amber';

        // Risk pill badge
        let riskBadgeHtml = '';
        if (isCritical) {
            riskBadgeHtml = `<span class="student-risk-pill pill-red">🚨 Critic (${student.riskScore} pct)</span>`;
        } else if (isModerate) {
            riskBadgeHtml = `<span class="student-risk-pill pill-amber">⚠️ Atenție (${student.riskScore} pct)</span>`;
        } else {
            riskBadgeHtml = `<span class="student-risk-pill pill-green">🛡️ Risc Scăzut</span>`;
        }

        // Metrics values & colors
        const doneTestsLabel = student.doneTestsCount === 1 ? 'Test' : 'Teste';
        const pendingHomeworkLabel = student.pendingTestsCount === 1 ? 'Temă' : 'Teme';
        const avgDisplay = student.avgScoreNum !== null ? `${student.avgScoreNum}%` : '-';
        
        let avgColorClass = '';
        if (student.avgScoreNum !== null) {
            if (student.avgScoreNum < 45) avgColorClass = 'val-red';
            else if (student.avgScoreNum >= 75) avgColorClass = 'val-green';
            else avgColorClass = 'val-amber';
        }

        let homeworkColorClass = '';
        if (student.overdueTestsCount > 0) homeworkColorClass = 'val-red';
        else if (student.pendingTestsCount > 0) homeworkColorClass = 'val-amber';

        // Risk reasons tags
        let reasonsHtml = '';
        if (student.riskReasons.length > 0 && student.riskScore >= 40) {
            const displayReasons = student.riskReasons.slice(0, 3);
            const tags = displayReasons.map(r => {
                const isRed = r.includes('depășit') || r.includes('14 zile') || isCritical;
                return `<span class="student-reason-tag ${isRed ? 'tag-red' : ''}">${escapeHtml(r)}</span>`;
            }).join('');
            reasonsHtml = `<div class="student-reasons-wrap">${tags}</div>`;
        } else {
            reasonsHtml = `
                <div class="student-reasons-wrap">
                    <span class="student-reason-tag tag-green">✨ Ritm de lucru optim</span>
                    <span class="student-reason-tag tag-green">✅ Fără teme restante</span>
                </div>
            `;
        }

        const initialChar = (student.username || '?').charAt(0).toUpperCase();
        const fullName = student.full_name || student.name || '';

        card.innerHTML = `
            <div class="student-card-header">
                <div class="student-avatar-wrap">
                    <div class="student-card-avatar ${avatarClass}">
                        ${initialChar}
                    </div>
                    <div class="student-card-names">
                        <div class="student-card-username" title="${escapeHtml(student.username)}">${escapeHtml(student.username)}</div>
                        ${fullName ? `<div class="student-card-fullname" title="${escapeHtml(fullName)}">${escapeHtml(fullName)}</div>` : ''}
                    </div>
                </div>
                ${riskBadgeHtml}
            </div>

            <div class="student-metrics-grid">
                <div class="student-metric-cell">
                    <span class="student-metric-val">${student.doneTestsCount}</span>
                    <span class="student-metric-lbl">${doneTestsLabel}</span>
                </div>
                <div class="student-metric-cell">
                    <span class="student-metric-val ${homeworkColorClass}">${student.pendingTestsCount}</span>
                    <span class="student-metric-lbl">${pendingHomeworkLabel}</span>
                </div>
                <div class="student-metric-cell">
                    <span class="student-metric-val ${avgColorClass}">${avgDisplay}</span>
                    <span class="student-metric-lbl">Medie</span>
                </div>
            </div>

            ${reasonsHtml}

            <div class="student-card-footer">
                <span class="student-card-view-btn">
                    <span>👁️ Vezi Fișa</span>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                </span>
                <button type="button" class="btn-smart-recovery-pill" onclick="event.stopPropagation(); openSmartRecoveryModal('${escapeHtml(student.username)}')" title="Generează rapid o temă de recuperare personalizată">
                    <span>⚡ Recuperare</span>
                </button>
            </div>
        `;
        grid.appendChild(card);
    });
}

function closeSituatieDetail() {
    document.getElementById('situatie-detail-view').style.display = 'none';
    document.getElementById('situatie-list-view').style.display = 'block';
}

async function openSituatieDetail(username) {
    document.getElementById('situatie-list-view').style.display = 'none';
    document.getElementById('situatie-detail-view').style.display = 'block';
    document.getElementById('situatie-detail-name').textContent = username;

    if (!resultsData || resultsData.length === 0) {
        try {
            await loadResults();
        } catch (e) { }
    }

    const target = (username || '').toLowerCase().trim();
    const studentResults = resultsData.filter(r => {
        const u = (r.student_username || '').toLowerCase().trim();
        const n = (r.student_name || '').toLowerCase().trim();
        return (u === target || n === target) && r.test_type !== 'category_coverage' && r.test_type !== 'lead_diagnostic';
    });
    const studentPending = assignedTestsData.filter(t => (t.student_username || '').toLowerCase().trim() === target && t.status === 'pending');

    // Render stats
    let total = studentResults.length;
    let avg = 0;
    let timeSum = 0;
    if (total > 0) {
        const sumPct = studentResults.reduce((acc, r) => acc + (r.score / r.total_points) * 100, 0);
        avg = Math.round(sumPct / total);
        timeSum = studentResults.reduce((acc, r) => acc + r.time_taken_ms, 0);
    }
    document.getElementById('stat-total').textContent = total;
    document.getElementById('stat-avg').textContent = avg;
    document.getElementById('stat-time').textContent = total > 0 ? formatTime(Math.round(timeSum / total)) : '0m';

    // Render Student Category Coverage
    loadAdminStudentCoverage(username);

    // Render Assigned
    const assignedList = document.getElementById('situatie-assigned-list');
    if (studentPending.length === 0) {
        assignedList.innerHTML = '<p style="font-size:13px; opacity:0.6;">Niciun test asignat în așteptare.</p>';
    } else {
        assignedList.innerHTML = studentPending.map(pt => {
            const answered = pt.answered_count || 0;
            const total = pt.target_length || (pt.questions_ids ? pt.questions_ids.length : 0);
            const pct = total > 0 ? Math.round((answered / total) * 100) : 0;
            const isOverdue = new Date(pt.deadline) < new Date();
            const statusText = answered > 0 ? (answered === total ? 'Completat' : 'În lucru') : 'Neînceput';
            const statusColor = answered > 0 ? 'var(--accent-purple)' : 'var(--text-muted)';

            return `
                <div style="background:rgba(255,255,255,0.03); border:1px solid var(--border-subtle); border-radius:10px; padding:14px 16px; margin-bottom:12px; display:flex; flex-direction:column; gap:10px;">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px;">
                        <div>
                            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                                <span style="font-weight:700; font-size:15px; color:var(--text-primary);">${escapeHtml(pt.title || ('Test ' + pt.exam_type))}</span>
                                ${pt.title ? `<span class="badge" style="background:rgba(255,255,255,0.08); font-size:11px;">${escapeHtml(pt.exam_type)}</span>` : ''}
                                <span class="badge" style="background:rgba(124,106,255,0.15); color:var(--accent-purple); font-size:11px;">${total} întrebări</span>
                                ${isOverdue ? '<span class="badge" style="background:rgba(248,113,113,0.15); color:var(--accent-red); font-size:11px;">Depășit</span>' : ''}
                            </div>
                            <div style="font-size:12px; color:var(--text-secondary); margin-top:4px;">Deadline: <strong style="color:var(--accent-purple);">${formatEuropeanDateTime(pt.deadline)}</strong></div>
                        </div>
                        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                            <button class="btn btn-secondary" onclick="openEditDeadlineModal('${pt.id}', '${pt.deadline}', '${escapeHtml(pt.student_username)}')" style="padding:6px 12px; font-size:12px; border-color:var(--accent-purple); color:var(--accent-purple); white-space:nowrap;">🕒 Modifică Termen</button>
                            <button class="btn ${answered > 0 ? 'btn-primary' : 'btn-secondary'}" onclick="previewAssignedTest('${pt.id}')" style="padding:6px 12px; font-size:12px; display:inline-flex; align-items:center; gap:5px; white-space:nowrap;">
                                <span>${answered > 0 ? '👁️' : '📋'}</span>
                                <span>${answered > 0 ? `Vezi Răspunsuri (${answered}/${total})` : 'Vizualizare Întrebări'}</span>
                            </button>
                            <button class="btn btn-secondary" onclick="reassignTest('${pt.id}')" style="padding:6px 12px; font-size:12px; border-color:rgba(251,191,36,0.45); color:#fbbf24; background:rgba(251,191,36,0.06); white-space:nowrap;" title="Șterge răspunsurile și prelungește termenul cu cel puțin 24h">🔄 Șterge & Reasignează</button>
                            <button class="btn btn-secondary" onclick="deleteAssignedTest('${pt.id}')" style="padding:6px 12px; font-size:12px; border-color:rgba(248,113,113,0.35); color:var(--accent-red); background:rgba(248,113,113,0.05); white-space:nowrap;" title="Șterge definitiv testul și toate răspunsurile din baza de date">🗑️ Șterge</button>
                        </div>
                    </div>
                    <div>
                        <div style="display:flex; justify-content:space-between; font-size:12px; margin-bottom:4px;">
                            <span style="color:var(--text-secondary);">Progres elev: <strong style="color:${statusColor}">${statusText}</strong></span>
                            <span style="font-weight:600; color:var(--text-primary); font-family:var(--font-code);">${answered}/${total} (${pct}%)</span>
                        </div>
                        <div style="background:rgba(255,255,255,0.08); border-radius:999px; height:8px; width:100%; overflow:hidden;">
                            <div style="background:linear-gradient(90deg, var(--accent-purple), #a78bfa); height:100%; width:${pct}%; border-radius:999px; transition:width 0.4s ease;"></div>
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    }

    // Render History
    const tbody = document.getElementById('results-body');
    tbody.innerHTML = '';
    if (studentResults.length === 0) {
        document.getElementById('empty-results').style.display = 'block';
        document.getElementById('wrapper-results').style.display = 'none';
    } else {
        document.getElementById('empty-results').style.display = 'none';
        document.getElementById('wrapper-results').style.display = 'block';

        studentResults.forEach(r => {
            const tr = document.createElement('tr');
            const dateStr = formatDate(r.created_at);
            const timeStr = formatTime(r.time_taken_ms);
            const pct = Math.round((r.score / r.total_points) * 100) || 0;
            const rawType = (r.test_type || 'initial').toLowerCase().trim();
            const isAssigned = r.assigned_test_id || rawType === 'tema' || rawType.startsWith('tema');
            const isInitial = !isAssigned && (rawType === 'initial' || rawType.startsWith('initial') || !r.test_type);
            const testInfo = getAdminTestInfo(r);
            let typeBadge = testInfo.badge;

            const blurDisplay = isAssigned ? '-' : (r.blur_count ?? 0);
            const timeDisplay = isAssigned ? '-' : timeStr;

            const isDiscussed = (r.is_discussed === true || r.student_email === 'discussed' || r.student_email === 'discutat');
            const isAft9 = /academie/i.test(testInfo.title || '') && (
                (Array.isArray(r.details_json) && r.details_json.length === 9) ||
                (Number(r.total_points) === 100 && Number(r.score) >= 10 && Number(r.score) <= 100 && Number(r.score) % 10 === 0)
            );
            let aftGrade = null;
            if (isAft9) {
                if (Array.isArray(r.details_json) && r.details_json.length === 9) {
                    const okCount = r.details_json.filter(d => d && (d.isCorrect === true || d.is_correct === true || d.correct === true)).length;
                    aftGrade = Math.min(10, okCount + 1);
                } else {
                    aftGrade = Math.round(Number(r.score) / 10);
                }
            }
            const aftBadgeHtml = aftGrade !== null
                ? `<div style="font-size:11.5px; color:#34d399; font-weight:700; margin-top:2px;">Nota AFT: ${aftGrade},00</div>`
                : '';
            const flaggedCount = Number.isFinite(Number(r.flagged_count))
                ? Number(r.flagged_count)
                : (Array.isArray(r.details_json) ? r.details_json.filter(d => d && (d.flagged === true || d.isFlagged === true)).length : 0);
            const flaggedPillHtml = flaggedCount > 0
                ? `<button class="btn btn-secondary btn-flagged-pill" onclick="viewResultDetails(${r.id}, 'flagged')" title="Vezi doar întrebările marcate cu steguleț de elev">🚩 ${flaggedCount}</button>`
                : '';

            tr.innerHTML = `
                        <td style="text-align: center; vertical-align: middle;">${typeBadge}</td>
                        <td style="text-align: center; vertical-align: middle; font-weight:700;">${r.score}/${r.total_points} <span style="color:var(--accent-purple); font-size:12px; margin-left:4px;">${pct}%</span>${aftBadgeHtml}</td>
                        <td style="text-align: center; vertical-align: middle;">${blurDisplay}</td>
                        <td style="text-align: center; vertical-align: middle;">${timeDisplay}</td>
                        <td style="text-align: center; vertical-align: middle; color:var(--text-secondary); font-size:12px;">${dateStr}</td>
                        <td style="text-align: center; vertical-align: middle;">
                            <div style="display: inline-flex; gap: 8px; justify-content: center; align-items: center;">
                                <button class="btn btn-secondary btn-discussed ${isDiscussed ? 'is-discussed' : 'not-discussed'}" onclick="toggleResultDiscussed(${r.id}, '${escapeHtml(r.student_username || username)}')" title="${isDiscussed ? 'Test marcat ca discutat. Click pentru a comuta.' : 'Click pentru a marca testul ca discutat'}" style="padding: 6px 12px; font-size: 13px; ${isDiscussed ? 'color: var(--accent-green); border-color: rgba(52, 211, 153, 0.4); background: rgba(52, 211, 153, 0.1);' : 'color: var(--text-secondary);'}">
                                    ${isDiscussed ? '✓ Discutat' : '💬 Discutat'}
                                </button>
                                ${flaggedPillHtml}
                                <button class="btn btn-secondary" style="padding: 6px 12px; font-size: 13px;" onclick="viewResultDetails(${r.id})">📊 Detalii</button>
                                <button class="btn btn-danger" style="padding: 6px 12px; font-size: 13px;" onclick="deleteResultHistory(${r.id}, '${escapeHtml(r.student_username || username)}')">🗑️ Șterge</button>
                            </div>
                        </td>
                    `;
            tbody.appendChild(tr);
        });
    }

    // Bind current student to Assign Button
    document.getElementById('assign-username').value = username;
    document.getElementById('assign-student-name').value = username;
}

function generateRadarChartSVG(categories) {
    const defaultCats = [
        { name: 'Fundamente', icon: '📘' },
        { name: 'Organizarea Datelor', icon: '📗' },
        { name: 'Subprograme', icon: '📙' },
        { name: 'Backtracking', icon: '📕' },
        { name: 'Grafuri si Arbori', icon: '📓' }
    ];

    const catMap = {};
    (categories || []).forEach(c => { catMap[c.category] = c.percent !== undefined ? c.percent : (c.percentage || 0); });

    const svgWidth = 840;
    const svgHeight = 440;
    const cx = 420, cy = 220, R = 115, n = 5;

    const getLogRadius = (pct) => {
        if (!pct || pct <= 0) return 0.08 * R;
        const norm = Math.min(Math.max(pct, 0), 100) / 100;
        const logRatio = Math.log10(1 + 9 * norm);
        return Math.max(logRatio, 0.08) * R;
    };

    const milestoneLevels = [
        { pct: 10, ratio: Math.log10(1 + 9 * 0.10) },
        { pct: 25, ratio: Math.log10(1 + 9 * 0.25) },
        { pct: 50, ratio: Math.log10(1 + 9 * 0.50) },
        { pct: 75, ratio: Math.log10(1 + 9 * 0.75) },
        { pct: 100, ratio: 1.0 }
    ];

    let gridSvg = '';
    milestoneLevels.forEach((m, mIdx) => {
        const pts = [];
        for (let i = 0; i < n; i++) {
            const angle = (-Math.PI / 2) + (i * 2 * Math.PI / n);
            const x = cx + m.ratio * R * Math.cos(angle);
            const y = cy + m.ratio * R * Math.sin(angle);
            pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
        }
        gridSvg += `<polygon class="radar-grid ${mIdx === milestoneLevels.length - 1 ? 'outer' : ''}" points="${pts.join(' ')}" style="fill: none; stroke: rgba(255,255,255,0.1); stroke-width: 1;" />`;
        const labelY = cy - m.ratio * R + 3;
        gridSvg += `<text x="${cx + 4}" y="${labelY.toFixed(1)}" fill="rgba(255,255,255,0.35)" font-size="9" font-family="monospace">${m.pct}%</text>`;
    });

    let axesSvg = '', dataPts = [], vertexSvg = '', labelsSvg = '';

    for (let i = 0; i < n; i++) {
        const catInfo = defaultCats[i];
        const pct = catMap[catInfo.name] !== undefined ? catMap[catInfo.name] : 0;
        const angle = (-Math.PI / 2) + (i * 2 * Math.PI / n);

        const axX = cx + R * Math.cos(angle), axY = cy + R * Math.sin(angle);
        axesSvg += `<line class="radar-axis" x1="${cx}" y1="${cy}" x2="${axX.toFixed(1)}" y2="${axY.toFixed(1)}" style="stroke: rgba(255,255,255,0.1); stroke-width: 1;" />`;

        const valR = getLogRadius(pct);
        const px = cx + valR * Math.cos(angle), py = cy + valR * Math.sin(angle);
        dataPts.push(`${px.toFixed(1)},${py.toFixed(1)}`);

        vertexSvg += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4" fill="#38bdf8"></circle>`;

        const labelR = R + 26;
        const lx = cx + labelR * Math.cos(angle), ly = cy + labelR * Math.sin(angle);
        
        let textAnchor = 'middle';
        if (Math.cos(angle) > 0.2) textAnchor = 'start';
        else if (Math.cos(angle) < -0.2) textAnchor = 'end';

        const pctColor = pct >= 80 ? '#34d399' : (pct >= 50 ? '#fbbf24' : (pct > 0 ? '#f87171' : '#94a3b8'));

        labelsSvg += `
            <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${textAnchor}" fill="#fff" font-size="12px" font-weight="600" dominant-baseline="central" style="font-family: var(--font-primary);">
                ${catInfo.icon} ${catInfo.name}
                <tspan dx="5" fill="${pctColor}">(${pct}%)</tspan>
            </text>
        `;
    }

    return `
        <svg viewBox="0 0 ${svgWidth} ${svgHeight}" style="width: 100%; height: auto; max-width: ${svgWidth}px; display: block; margin: 0 auto; overflow: visible;" xmlns="http://www.w3.org/2000/svg">
            ${gridSvg}
            ${axesSvg}
            <polygon points="${dataPts.join(' ')}" style="fill: rgba(124, 106, 255, 0.3); stroke: #7c6aff; stroke-width: 2;" />
            ${vertexSvg}
            ${labelsSvg}
        </svg>
    `;
}

function buildAftCompetencyStats(mastery) {
    const slotDefs = [
        { key: 'operatori', label: 'Operatori & Expresii', sources: [['Fundamente', 'Operatori si expresii']] },
        { key: 'control', label: 'Structuri de Control', sources: [['Fundamente', 'Structuri de control']] },
        { key: 'pseudocod', label: 'Pseudocod', sources: [['Fundamente', 'Pseudocod']] },
        { key: 'struct', label: 'Structuri (struct)', sources: [['Organizarea Datelor', 'Structuri de date (struct)']] },
        { key: 'tablouri', label: 'Vectori & Matrice', sources: [['Organizarea Datelor', 'Vectori'], ['Organizarea Datelor', 'Matrice']] },
        { key: 'siruri', label: 'Șiruri de Caractere', sources: [['Organizarea Datelor', 'Siruri de caractere']] },
        { key: 'subprograme', label: 'Subprograme', sources: [['Subprograme', 'Recursivitate'], ['Subprograme', 'Transmitere prin valoare'], ['Subprograme', 'Transmitere prin referinta']] },
        { key: 'backtracking', label: 'Backtracking', sources: [['Backtracking', 'Teorie si aplicare practica']] },
        { key: 'grafuri', label: 'Grafuri & Arbori', sources: [['Grafuri si Arbori', 'Grafuri neorientate'], ['Grafuri si Arbori', 'Arbori'], ['Grafuri si Arbori', 'Grafuri orientate']] }
    ];

    const safeMastery = (mastery && typeof mastery === 'object') ? mastery : {};
    const slots = slotDefs.map(def => {
        let seen = 0;
        let correct = 0;
        def.sources.forEach(([cat, sub]) => {
            const subObj = safeMastery[cat] && safeMastery[cat].subcategories && safeMastery[cat].subcategories[sub];
            if (subObj) {
                seen += Number(subObj.seen) || 0;
                correct += Number(subObj.correct) || 0;
            }
        });
        let status = 'untouched';
        let percentage = null;
        if (seen > 0) {
            percentage = Math.round((correct / seen) * 100);
            if (percentage < 60) status = 'critical';
            else if (percentage < 80) status = 'warning';
            else status = 'ready';
        }
        return {
            key: def.key,
            label: def.label,
            seen,
            correct,
            percentage,
            status
        };
    });

    const readyCount = slots.filter(s => s.status === 'ready').length;
    const touchedCount = slots.filter(s => s.seen > 0).length;
    const criticalSlots = slots
        .filter(s => s.status === 'critical')
        .sort((a, b) => a.percentage - b.percentage);

    return { slots, readyCount, touchedCount, criticalSlots };
}
window.buildAftCompetencyStats = buildAftCompetencyStats;

function renderAftCompetencyMap(mastery) {
    const { slots, readyCount, criticalSlots } = buildAftCompetencyStats(mastery);
    const statusStyles = {
        ready: { color: '#34d399', border: 'rgba(52, 211, 153, 0.35)', bg: 'rgba(52, 211, 153, 0.08)', bar: '#34d399', badge: 'Pregătit' },
        warning: { color: '#fbbf24', border: 'rgba(251, 191, 36, 0.35)', bg: 'rgba(251, 191, 36, 0.08)', bar: '#fbbf24', badge: 'De consolidat' },
        critical: { color: '#f87171', border: 'rgba(248, 113, 113, 0.38)', bg: 'rgba(248, 113, 113, 0.09)', bar: '#f87171', badge: 'Prioritar' },
        untouched: { color: '#94a3b8', border: 'rgba(148, 163, 184, 0.2)', bg: 'rgba(255, 255, 255, 0.02)', bar: '#475569', badge: 'Neatins' }
    };

    const alertHtml = criticalSlots.length > 0
        ? `<div style="margin-bottom: 12px; padding: 8px 12px; border-radius: 8px; background: rgba(248, 113, 113, 0.08); border: 1px solid rgba(248, 113, 113, 0.3); font-size: 12px; color: #fecaca; line-height: 1.45;">
                Sloturi prioritare pentru remediere: <strong>${criticalSlots.slice(0, 3).map(s => `${escapeHtml(s.label)} (${s.percentage}%)`).join(', ')}</strong>
            </div>`
        : '';

    const cardsHtml = slots.map(slot => {
        const st = statusStyles[slot.status];
        const pctLabel = slot.percentage === null ? '—' : `${slot.percentage}%`;
        const widthPct = slot.percentage === null ? 0 : slot.percentage;
        const countLabel = slot.seen > 0 ? `${slot.correct}/${slot.seen} corecte` : 'Nicio întrebare';
        return `
            <div style="background: ${st.bg}; border: 1px solid ${st.border}; border-radius: 8px; padding: 10px 12px; min-width: 0;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap: 6px; margin-bottom: 6px;">
                    <span style="font-size: 12px; font-weight: 700; color: #f1f5f9; line-height: 1.25;">${escapeHtml(slot.label)}</span>
                    <span style="font-size: 13px; font-weight: 800; color: ${st.color}; flex-shrink: 0;">${pctLabel}</span>
                </div>
                <div style="height: 5px; background: rgba(255,255,255,0.07); border-radius: 10px; overflow: hidden; margin-bottom: 6px;">
                    <div style="height: 100%; width: ${widthPct}%; background: ${st.bar}; border-radius: 10px;"></div>
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; gap: 6px; font-size: 10.5px;">
                    <span style="color: var(--text-secondary);">${countLabel}</span>
                    <span style="color: ${st.color}; font-weight: 700;">${st.badge}</span>
                </div>
            </div>
        `;
    }).join('');

    return `
        <div id="situatie-aft-competency-map" style="margin-top: 18px; padding-top: 16px; border-top: 1px solid var(--border-subtle);">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap: 8px; margin-bottom: 10px;">
                <div style="font-size: 14px; font-weight: 800; color: #fff; display:flex; align-items:center; gap: 6px;">
                    <span>🎯</span> Pregătire Examen AFT (9 Sloturi)
                </div>
                <span class="badge" style="background: rgba(52, 211, 153, 0.14); color: #34d399; border: 1px solid rgba(52, 211, 153, 0.35); font-size: 11px; font-weight: 700;">
                    ${readyCount}/9 pregătite
                </span>
            </div>
            ${alertHtml}
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 10px;">
                ${cardsHtml}
            </div>
        </div>
    `;
}
window.renderAftCompetencyMap = renderAftCompetencyMap;

async function loadAdminStudentCoverage(username) {
    const listEl = document.getElementById('situatie-admin-categories-list');
    const percentEl = document.getElementById('situatie-admin-coverage-percent');
    const fillEl = document.getElementById('situatie-admin-master-fill');
    if (!listEl) return;

    listEl.innerHTML = '<div style="grid-column: 1 / -1; text-align:center; color:var(--text-secondary); font-size:12px; padding:10px;">Se încarcă progresul...</div>';

    try {
        const res = await fetchWithToken(`/.netlify/functions/fetch-mastery?username=${encodeURIComponent(username)}`);
        if (!res.ok) {
            listEl.innerHTML = '<div style="grid-column: 1 / -1; color:var(--text-muted); font-size:12px;">Nu s-au putut încărca datele de acoperire.</div>';
            return;
        }
        const data = await res.json();
        
        const catArray = Object.keys(data.mastery).map(catName => ({
            category: catName,
            percent: data.mastery[catName].percentage,
            mastered: data.mastery[catName].correct,
            total: data.mastery[catName].seen,
        }));
        
        let totalMastered = 0, totalSeen = 0;
        catArray.forEach(c => { totalMastered += c.mastered; totalSeen += c.total; });
        const overall_percent = totalSeen > 0 ? Math.round((totalMastered/totalSeen)*100) : 0;

        if (percentEl) percentEl.textContent = `${overall_percent}% Acuratețe (${totalMastered}/${totalSeen} corecte)`;
        if (fillEl) fillEl.style.width = `${overall_percent}%`;

        const radarHtml = generateRadarChartSVG(catArray);

        const catIcons = {
            'Fundamente': '📘',
            'Organizarea Datelor': '📗',
            'Subprograme': '📙',
            'Backtracking': '📕',
            'Grafuri si Arbori': '📓'
        };

        let html = `
            <div style="grid-column: 1 / -1; margin-bottom: 20px;">
                ${radarHtml}
            </div>
        `;

        if (catArray.length > 0) {
            html += catArray.map(cat => {
                const icon = catIcons[cat.category] || '📂';
                let statusColor = cat.percent >= 80 ? 'var(--accent-green)' : (cat.percent >= 50 ? 'var(--accent-yellow)' : 'var(--accent-red)');
                let statusText = cat.percent >= 80 ? 'Stăpânit' : (cat.percent >= 50 ? 'Aproape' : (cat.total > 0 ? 'Risc ridicat. Trebuie lucrat' : 'Neatins'));
                return `
                    <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 10px 12px; margin-bottom: 10px;">
                        <div style="display:flex; justify-content:space-between; font-size: 13px; font-weight: 700; color: #fff; margin-bottom: 4px;">
                            <span>${icon} ${escapeHtml(cat.category)}</span>
                            <span style="color: ${statusColor};">${cat.percent}% — ${statusText}</span>
                        </div>
                        <div style="height: 6px; background: rgba(255,255,255,0.06); border-radius: 10px; overflow: hidden; margin-bottom: 4px;">
                            <div style="height: 100%; background: linear-gradient(90deg, var(--accent-purple), #38bdf8); width: ${cat.percent}%; border-radius: 10px;"></div>
                        </div>
                        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: var(--text-secondary);">
                            <span>${cat.mastered}/${cat.total} întrebări răspuns corect</span>
                        </div>
                    </div>
                `;
            }).join('');
        }
        html += renderAftCompetencyMap(data.mastery);
        listEl.innerHTML = html;
        // set layout to stack items
        listEl.style.display = 'block';

    } catch (e) {
        console.error('Error loading admin student coverage:', e);
        listEl.innerHTML = '<div style="grid-column: 1 / -1; color:var(--text-muted); font-size:12px;">Eroare la încărcare.</div>';
    }
}
window.loadAdminStudentCoverage = loadAdminStudentCoverage;

async function openStudentPracticeDetails(username, category = 'all') {
    const modal = document.getElementById('modal-details');
    const titleEl = document.getElementById('details-student-name');
    const metaEl = document.getElementById('details-student-meta');
    const listEl = document.getElementById('details-list');

    modal.style.display = 'flex';
    titleEl.textContent = `📚 Lucru Individual: ${username}`;
    metaEl.textContent = `Se încarcă întrebările (${category === 'all' ? 'Toate Categoriile' : category})...`;
    listEl.innerHTML = '<div style="text-align:center; padding: 40px;"><div class="spinner" style="margin: 0 auto 12px auto;"></div><p style="color:var(--text-secondary);">Se preiau răspunsurile elevului...</p></div>';

    try {
        const res = await fetchWithToken(`/.netlify/functions/manage-practice?action=get_student_practice_details&student_username=${encodeURIComponent(username)}&category=${encodeURIComponent(category)}`);
        if (!res.ok) throw new Error('Nu s-au putut prelua detaliile de lucru individual.');
        const data = await res.json();

        const totalQs = (data.details || []).length;
        const correctQs = (data.details || []).filter(d => d && d.isCorrect === true).length;
        const assignedQs = (data.details || []).filter(d => d && d.isAssigned === true).length;
        const wrongQs = (data.details || []).filter(d => d && !d.isCorrect && !d.isAssigned).length;

        currentSelectedResult = {
            student_name: username,
            student_username: username,
            score: correctQs,
            total_points: totalQs,
            time_taken_ms: 0,
            blur_count: 0,
            details_json: data.details || []
        };

        const countAllEl = document.getElementById('count-all');
        const countWrongEl = document.getElementById('count-wrong');
        const countCorrectEl = document.getElementById('count-correct');
        const countFlaggedEl = document.getElementById('count-flagged');
        const filterBtnFlagged = document.getElementById('filter-btn-flagged');
        if (countAllEl) countAllEl.textContent = totalQs;
        if (countWrongEl) countWrongEl.textContent = wrongQs;
        if (countCorrectEl) countCorrectEl.textContent = correctQs;
        if (countFlaggedEl) countFlaggedEl.textContent = 0;
        if (filterBtnFlagged) filterBtnFlagged.style.display = 'none';

        metaEl.textContent = `Total: ${totalQs} întrebări întâlnite (${correctQs} corecte, ${wrongQs} greșite) • ${category === 'all' ? 'Toate Categoriile' : category}`;

        // Reset filter buttons UI
        document.querySelectorAll('.details-filter-btn').forEach(btn => btn.classList.remove('active'));
        const defaultFilterBtn = document.getElementById('filter-btn-all');
        if (defaultFilterBtn) defaultFilterBtn.classList.add('active');

        renderDetailsList(data.details || [], 'all');
    } catch (e) {
        console.error('Error opening student practice details:', e);
        listEl.innerHTML = `<p style="color:var(--accent-red); padding:20px; text-align:center;">Eroare: ${escapeHtml(e.message)}</p>`;
    }
}
window.openStudentPracticeDetails = openStudentPracticeDetails;



async function fetchStudentQuestionStatus(username) {
    if (!username) return {};
    const lower = username.toLowerCase().trim();
    try {
        const res = await fetchWithToken(`/.netlify/functions/manage-practice?action=get_student_practice_details&student_username=${encodeURIComponent(username)}&category=all&include_assigned=true`);
        const map = {};
        const assignedSet = new Set();
        if (res.ok) {
            const data = await res.json();
            (data.details || []).forEach(item => {
                if (item && item.id) {
                    if (item.status === 'ASIGNAT' || item.isAssigned) {
                        map[item.id] = 'ASIGNAT';
                        assignedSet.add(Number(item.id));
                    } else {
                        map[item.id] = item.isCorrect ? 'CORECT' : 'GRESIT';
                    }
                }
            });
        }

        // Cross-check assignedTestsData for pending assignments
        if (Array.isArray(assignedTestsData) && assignedTestsData.length > 0) {
            const pendingTests = assignedTestsData.filter(t => 
                (t.student_username || '').toLowerCase().trim() === lower && 
                t.status === 'pending'
            );
            pendingTests.forEach(t => {
                let qIds = t.questions_ids;
                if (typeof qIds === 'string') {
                    try { qIds = JSON.parse(qIds); } catch(e) { qIds = []; }
                }
                if (Array.isArray(qIds)) {
                    qIds.forEach(id => {
                        const numId = Number(id);
                        if (!isNaN(numId)) {
                            assignedSet.add(numId);
                            if (!map[numId]) {
                                map[numId] = 'ASIGNAT';
                            }
                        }
                    });
                }
            });
        }

        studentQuestionStatusCache.set(lower, map);
        studentAssignedSetCache.set(lower, assignedSet);
        return map;
    } catch (err) {
        console.error('Error fetching student question status:', err);
        return studentQuestionStatusCache.get(lower) || {};
    }
}
window.fetchStudentQuestionStatus = fetchStudentQuestionStatus;

async function openManualSelectModal() {
    isSelectingForPreset = false;
    const modal = document.getElementById('modal-manual-select');
    if (modal) {
        modal.style.zIndex = '1060';
        modal.style.display = 'flex';
    }
    const list = document.getElementById('manual-select-list');

    // Sync category filter with assign-category
    const assignCat = document.getElementById('assign-category') ? document.getElementById('assign-category').value : 'Diverse';
    const modalCat = document.getElementById('manual-filter-cat');
    if (modalCat) modalCat.value = assignCat;

    const diffSelect = document.getElementById('manual-filter-diff');
    if (diffSelect) diffSelect.value = 'Toate';

    const statusSelect = document.getElementById('manual-filter-status');
    if (statusSelect) {
        statusSelect.style.display = '';
        statusSelect.value = 'Toate';
    }

    const targetUsername = isSelectingForPreset ? '' : (document.getElementById('assign-username')?.value || '');
    const needsQuestions = !questionsData || questionsData.length === 0;
    const needsStudentStatus = !!(targetUsername && !studentQuestionStatusCache.has(targetUsername.toLowerCase().trim()));

    if (needsQuestions || needsStudentStatus) {
        if (list) list.innerHTML = '<div style="text-align:center; padding: 40px;"><div class="spinner" style="margin: 0 auto 12px auto;"></div><p style="color:var(--text-secondary);">Se pregătesc datele elevului și întrebările...</p></div>';
        const promises = [];
        if (needsQuestions) promises.push(loadQuestions());
        if (needsStudentStatus) promises.push(fetchStudentQuestionStatus(targetUsername));
        try {
            await Promise.all(promises);
        } catch(e) {
            console.error('Eroare loadQuestions/studentStatus:', e);
        }
    }

    renderManualSelectionList();
}
window.openManualSelectModal = openManualSelectModal;

function closeManualSelectModal() {
    const modal = document.getElementById('modal-manual-select');
    if (modal) modal.style.display = 'none';
    const statusSelect = document.getElementById('manual-filter-status');
    if (statusSelect) {
        statusSelect.style.display = '';
        statusSelect.value = 'Toate';
    }
    isSelectingForPreset = false;
}
window.closeManualSelectModal = closeManualSelectModal;

function getStudentQuestionStatus(username) {
    if (!username) return {};
    const lowerUser = username.toLowerCase().trim();
    if (studentQuestionStatusCache.has(lowerUser)) {
        return studentQuestionStatusCache.get(lowerUser);
    }
    const statusMap = {};
    if (!resultsData) return statusMap;
    const studentResults = resultsData.filter(r => 
        (r.student_name && r.student_name.toLowerCase().trim() === lowerUser) || 
        (r.student_username && r.student_username.toLowerCase().trim() === lowerUser)
    );

    studentResults.forEach(r => {
        let details = r.details_json;
        if (typeof details === 'string') {
            try { details = JSON.parse(details); } catch(e) { details = []; }
        }
        if (Array.isArray(details)) {
            details.forEach(item => {
                if (item && item.id) {
                    if (item.isCorrect) {
                        statusMap[item.id] = 'CORECT'; // Prioritize correct
                    } else if (statusMap[item.id] !== 'CORECT') {
                        statusMap[item.id] = 'GRESIT';
                    }
                }
            });
        }
    });
    return statusMap;
}

window.updateManualSubcats = function() {
    const cat = document.getElementById('manual-filter-subject').value;
    const subcatSelect = document.getElementById('manual-filter-subcat');
    if (!subcatSelect) return;
    if (cat === 'Toate') {
        subcatSelect.style.display = 'none';
        subcatSelect.innerHTML = '<option value="Toate">Toate Subcategoriile</option>';
        return;
    }
    subcatSelect.style.display = 'block';
    subcatSelect.innerHTML = '<option value="Toate">Toate Subcategoriile</option>';
    if (subcategoriesMap[cat]) {
        subcategoriesMap[cat].forEach(s => {
            const opt = document.createElement('option');
            opt.value = s;
            opt.textContent = s;
            subcatSelect.appendChild(opt);
        });
    }
};


function loadMoreManualQuestions() {
    manualQuestionsRenderLimit += 60;
    renderManualSelectionList(true);
}
window.loadMoreManualQuestions = loadMoreManualQuestions;

function renderManualSelectionList(isLoadMore = false) {
    const list = document.getElementById('manual-select-list');
    if (!list) return;

    if (!isLoadMore) {
        manualQuestionsRenderLimit = 60;
    }

    const searchTerm = (document.getElementById('manual-search')?.value || '').toLowerCase().trim();
    const modalCat = document.getElementById('manual-filter-cat');
    const defaultCat = isSelectingForPreset 
        ? (document.getElementById('preset-category')?.value || 'Diverse')
        : (document.getElementById('assign-category')?.value || 'Diverse');
    const examType = modalCat ? modalCat.value : defaultCat;
    
    const modalSubject = document.getElementById('manual-filter-subject');
    const subject = modalSubject ? modalSubject.value : 'Toate';
    
    const modalSubcat = document.getElementById('manual-filter-subcat');
    const subcat = modalSubcat ? modalSubcat.value : 'Toate';

    const modalDiff = document.getElementById('manual-filter-diff');
    const diff = modalDiff ? modalDiff.value : 'Toate';

    const modalStatus = document.getElementById('manual-filter-status');
    const statusFilter = isSelectingForPreset ? 'Toate' : (modalStatus ? modalStatus.value : 'Toate');
    
    const targetUsername = isSelectingForPreset ? '' : (document.getElementById('assign-username')?.value || '');
    const lowerUser = targetUsername ? targetUsername.toLowerCase().trim() : '';
    const statusMap = targetUsername ? getStudentQuestionStatus(targetUsername) : {};
    const currentlyAssignedSet = (lowerUser && studentAssignedSetCache.has(lowerUser)) 
        ? studentAssignedSetCache.get(lowerUser) 
        : new Set();

    let filtered = Array.isArray(questionsData) ? questionsData : [];
    if (examType && examType !== 'Toate') {
        filtered = filtered.filter(q => (q.exam_type || 'Diverse').includes(examType));
    }
    if (subject !== 'Toate') {
        filtered = filtered.filter(q => (q.category || '') === subject);
    }
    if (subcat !== 'Toate') {
        filtered = filtered.filter(q => (q.subcategory || '') === subcat);
    }
    if (diff !== 'Toate' && diff !== '') {
        filtered = filtered.filter(q => (q.difficulty || 'medium') === diff);
    }
    if (statusFilter !== 'Toate' && targetUsername) {
        filtered = filtered.filter(q => {
            const st = statusMap[q.id] || 'NOU';
            if (statusFilter === 'ASIGNAT') {
                return st === 'ASIGNAT' || currentlyAssignedSet.has(Number(q.id));
            }
            return st === statusFilter;
        });
    }

    if (searchTerm) {
        filtered = filtered.filter(q =>
            (q.text || '').toLowerCase().includes(searchTerm) ||
            (q.code || '').toLowerCase().includes(searchTerm) ||
            (q.category || '').toLowerCase().includes(searchTerm) ||
            (q.subcategory || '').toLowerCase().includes(searchTerm) ||
            String(q.id).includes(searchTerm)
        );
    }

    list.innerHTML = '';

    if (filtered.length === 0) {
        list.innerHTML = '<p style="color:var(--text-secondary); text-align:center; padding: 30px;">Nu există întrebări disponibile conform filtrelor selectate.</p>';
        return;
    }

    // Sort: selected questions first so admin always sees what they picked
    const selectedList = [];
    const unselectedList = [];
    filtered.forEach(q => {
        if (manuallySelectedQuestions.has(q.id) || manuallySelectedQuestions.has(Number(q.id)) || manuallySelectedQuestions.has(String(q.id))) {
            selectedList.push(q);
        } else {
            unselectedList.push(q);
        }
    });
    
    // Sort by difficulty (easy -> medium -> hard)
    const diffWeight = { 'easy': 1, 'medium': 2, 'hard': 3 };
    const getWeight = q => diffWeight[q.difficulty || 'medium'] || 2;
    
    selectedList.sort((a, b) => getWeight(a) - getWeight(b));
    unselectedList.sort((a, b) => getWeight(a) - getWeight(b));

    const sortedFiltered = [...selectedList, ...unselectedList];

    const toRender = sortedFiltered.slice(0, manualQuestionsRenderLimit);

    toRender.forEach((q) => {
        const card = document.createElement('div');
        card.className = 'detail-card';
        card.style.display = 'flex';
        card.style.gap = '14px';
        card.style.alignItems = 'flex-start';
        card.style.padding = '16px';
        card.style.border = '1px solid var(--border-color, rgba(255,255,255,0.08))';
        card.style.borderRadius = '8px';
        card.style.background = 'var(--bg-card, rgba(255,255,255,0.02))';
        card.style.overflow = 'hidden';
        card.style.flexShrink = '0';
        card.style.width = '100%';
        card.style.boxSizing = 'border-box';

        const R = window.AcaDeRenderer;
        const isChecked = (manuallySelectedQuestions.has(q.id) || manuallySelectedQuestions.has(Number(q.id)) || manuallySelectedQuestions.has(String(q.id))) ? 'checked' : '';
        const formattedCode = formatCodeText(q.code);

        let optsHtml = '';
        try {
            let opts = q.options;
            if (!opts && q.options_json) {
                opts = typeof q.options_json === 'string' ? JSON.parse(q.options_json) : q.options_json;
            }
            if (opts && Array.isArray(opts)) {
                const optCodeModes = (R && R.resolveOptionsCodeModes) ? R.resolveOptionsCodeModes(opts, q.type) : [];
                optsHtml = opts.map((opt, i) => {
                    const isCorrect = i === q.correct_index;
                    const isCodeOpt = optCodeModes.length > i ? optCodeModes[i] : (R ? R.isCodeOption(opt, q.type) : false);
                    const optInner = R ? R.renderOptionHtml(opt, q.type, q.subcategory, isCodeOpt) : escapeHtml(opt);
                    return `<div class="detail-opt ${isCorrect ? 'opt-correct' : ''} ${isCodeOpt ? 'code-option' : ''}" style="margin-bottom:4px;"><span><strong>${String.fromCharCode(65 + i)}.</strong> ${optInner}</span>${isCorrect ? '<span class="detail-opt-tag tag-correct">Corect</span>' : ''}</div>`;
                }).join('');
                optsHtml = `<div style="margin-top:8px;">${optsHtml}</div>`;
            }
        } catch (e) { }

        let statusHtml = `<div style="padding: 6px 12px; font-size: 13px; font-weight: bold; border-radius: 6px; background:var(--bg-lighter); color:var(--text-secondary); box-shadow: 0 2px 8px rgba(0,0,0,0.1); display: inline-flex; align-items: center; gap: 6px;"><span style="font-size: 14px;">🆕</span> NOU</div>`;
        if (statusMap[q.id] === 'CORECT') {
            statusHtml = `<div style="padding: 6px 12px; font-size: 13px; font-weight: bold; border-radius: 6px; background:rgba(74, 222, 128, 0.15); color:var(--accent-green); box-shadow: 0 2px 8px rgba(74, 222, 128, 0.1); display: inline-flex; align-items: center; gap: 6px;"><span style="font-size: 14px;">✅</span> CORECT</div>`;
        } else if (statusMap[q.id] === 'GRESIT') {
            statusHtml = `<div style="padding: 6px 12px; font-size: 13px; font-weight: bold; border-radius: 6px; background:rgba(239, 68, 68, 0.15); color:var(--accent-red); box-shadow: 0 2px 8px rgba(239, 68, 68, 0.1); display: inline-flex; align-items: center; gap: 6px;"><span style="font-size: 14px;">❌</span> GREȘIT</div>`;
        } else if (statusMap[q.id] === 'ASIGNAT') {
            statusHtml = `<div style="padding: 6px 12px; font-size: 13px; font-weight: bold; border-radius: 6px; background:rgba(245, 158, 11, 0.15); color:#f59e0b; border: 1px solid rgba(245, 158, 11, 0.3); box-shadow: 0 2px 8px rgba(245, 158, 11, 0.1); display: inline-flex; align-items: center; gap: 6px;"><span style="font-size: 14px;">⏳</span> ASIGNAT</div>`;
        }

        const diffBadgeClass = q.difficulty === 'easy' ? 'badge-easy' : (q.difficulty === 'hard' ? 'badge-hard' : 'badge-medium');
        const diffLabel = q.difficulty === 'easy' ? 'Ușoară' : (q.difficulty === 'hard' ? 'Grea' : 'Medie');

        card.innerHTML = `
            <div style="margin-top: 4px; padding: 4px; flex-shrink: 0;">
                <input type="checkbox" id="chk-manual-q-${q.id}" style="width: 20px; height: 20px; cursor: pointer; accent-color: var(--accent-purple, #7c6aff);" onchange="toggleManualSelection(${q.id}, this.checked)" ${isChecked}>
            </div>
            <div style="flex: 1; min-width: 0; display: flex; flex-direction: column;">
                <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                    <span class="badge ${diffBadgeClass}">${diffLabel}</span>
                    <span class="badge" style="background:rgba(255,255,255,0.1);">${q.exam_type || 'Diverse'}</span>
                    <span class="badge" style="background:rgba(124,106,255,0.15); color:var(--accent-purple);">${q.category || ''}</span>
                    ${q.subcategory ? `<span class="badge" style="background:rgba(255,255,255,0.05); font-size:11px;">${q.subcategory}</span>` : ''}
                    ${currentlyAssignedSet.has(Number(q.id)) && statusMap[q.id] !== 'ASIGNAT' ? `<span class="badge" style="background:rgba(245,158,11,0.15); color:#f59e0b; border:1px solid rgba(245,158,11,0.3); font-size:11px;">⏳ În temă activă</span>` : ''}
                    <span style="font-size: 11px; color: var(--text-secondary); margin-left: auto;">ID: #${q.id}</span>
                </div>
                <label for="chk-manual-q-${q.id}" class="q-text" style="margin-top:8px; display:block; cursor:pointer; font-weight:500; white-space:pre-wrap; word-break:break-word;">${R ? R.renderRichTextHtml(q.text) : escapeHtml(formatQuestionText(q.text))}</label>
                ${formattedCode ? `<div class="detail-code" style="background:#0c0d1e; padding:10px; border-radius:4px; font-size:12px; color:#a6accd; margin:8px 0; max-width:100%; overflow-x:auto;">${R ? R.renderCodeBlockHtml(formattedCode, { subcategory: q.subcategory }) : `<pre style="margin:0; font-family: monospace; white-space: pre-wrap; word-break: break-word;">${escapeHtml(formattedCode)}</pre>`}</div>` : ''}
                ${(() => {
                const qImgs = parseImageUrls(q.image_url);
                return qImgs.length > 0 ? `
                        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; margin:10px auto; text-align:center; width:100%;">
                            ${qImgs.map(u => `<img src="${escapeHtml(u)}" style="max-height:180px; border-radius:8px; max-width:100%; display:block; margin:0 auto; box-shadow:0 4px 10px rgba(0,0,0,0.3);">`).join('')}
                        </div>` : '';
            })()}
                ${optsHtml}
                <div style="display: flex; justify-content: flex-end; align-items: center; margin-top: 16px; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 12px;">
                    ${isSelectingForPreset ? `<span style="font-size: 12px; color: var(--accent-purple); font-weight: 600;">📋 Pentru Test Predefinit</span>` : `<span style="font-size: 12px; color: var(--text-muted); margin-right: 12px;">Status Elev Curent:</span>${statusHtml}`}
                </div>
            </div>
        `;
        list.appendChild(card);
    });

    if (sortedFiltered.length > manualQuestionsRenderLimit) {
        const remaining = sortedFiltered.length - manualQuestionsRenderLimit;
        const loadMoreDiv = document.createElement('div');
        loadMoreDiv.style.textAlign = 'center';
        loadMoreDiv.style.padding = '18px 10px';
        loadMoreDiv.innerHTML = `
            <button type="button" class="btn btn-secondary" onclick="loadMoreManualQuestions()" style="padding: 9px 20px; font-size: 13px; font-weight: 600; border-color: rgba(124,106,255,0.4); background: rgba(124,106,255,0.15); color: #fff;">
                ⬇️ Încarcă încă 60 de întrebări (rămase: ${remaining})
            </button>
            <div style="font-size: 11px; color: var(--text-muted); margin-top: 6px;">Se afișează ${manualQuestionsRenderLimit} din ${sortedFiltered.length} întrebări filtrate</div>
        `;
        list.appendChild(loadMoreDiv);
    }

    if (window.AcaDeRenderer) window.AcaDeRenderer.enhanceContainer(list);
    else renderMath(list);
}
window.renderManualSelectionList = renderManualSelectionList;

function toggleManualSelection(qId, isSelected) {
    const numId = Number(qId);
    if (isSelected) {
        manuallySelectedQuestions.add(numId);
    } else {
        manuallySelectedQuestions.delete(numId);
        manuallySelectedQuestions.delete(String(qId));
    }
    const countEl = document.getElementById('manual-selected-count');
    if (countEl) countEl.innerText = `${manuallySelectedQuestions.size} selectate`;
}
window.toggleManualSelection = toggleManualSelection;

function confirmManualSelection() {
    const forPreset = isSelectingForPreset;
    closeManualSelectModal();

    if (forPreset) {
        presetSelectedQuestions = new Set(manuallySelectedQuestions);
        renderPresetSelectedPreview();
        return;
    }

    const status = document.getElementById('manual-selection-status');
    const inputCount = document.getElementById('assign-count');

    if (manuallySelectedQuestions.size > 0) {
        if (status) status.innerText = `Ai selectat manual ${manuallySelectedQuestions.size} întrebări.`;
        if (inputCount && parseInt(inputCount.value) < manuallySelectedQuestions.size) {
            inputCount.value = manuallySelectedQuestions.size;
        }
    } else {
        if (status) status.innerText = `Nicio întrebare selectată.`;
    }
}
window.confirmManualSelection = confirmManualSelection;

// State for Preset Tests & Assignment Modes (Centralized Module Level)

function setAssignMode(mode) {
    currentAssignMode = mode || 'dynamic';
    const btnDynamic = document.getElementById('btn-assign-mode-dynamic');
    const btnPreset = document.getElementById('btn-assign-mode-preset');
    const dynamicContainer = document.getElementById('assign-dynamic-container');
    const presetContainer = document.getElementById('assign-preset-container');
    const submitBtn = document.getElementById('btn-assign-save');

    const assignCategory = document.getElementById('assign-category');
    const assignCount = document.getElementById('assign-count');
    const assignPresetSelect = document.getElementById('assign-preset-select');

    if (currentAssignMode === 'preset') {
        if (btnDynamic) btnDynamic.classList.remove('active');
        if (btnPreset) btnPreset.classList.add('active');
        if (dynamicContainer) dynamicContainer.style.display = 'none';
        if (presetContainer) presetContainer.style.display = 'block';

        // Recomandare 1 Hardening: Dezactivare câmpuri din containerul dinamic ascuns & activare/cerință preset select
        if (assignCategory) {
            assignCategory.disabled = true;
            assignCategory.required = false;
        }
        if (assignCount) {
            assignCount.disabled = true;
            assignCount.required = false;
        }
        if (assignPresetSelect) {
            assignPresetSelect.disabled = false;
            assignPresetSelect.required = true;
        }

        if (submitBtn) {
            submitBtn.innerHTML = '<span>👁️ Previzualizează &amp; Trimite</span>';
        }
        populateAssignPresetDropdown();
    } else {
        if (btnDynamic) btnDynamic.classList.add('active');
        if (btnPreset) btnPreset.classList.remove('active');
        if (dynamicContainer) dynamicContainer.style.display = 'block';
        if (presetContainer) presetContainer.style.display = 'none';

        // Recomandare 1 Hardening: Activare & cerință câmpuri dinamice, dezactivare preset select
        if (assignCategory) {
            assignCategory.disabled = false;
            assignCategory.required = true;
        }
        if (assignCount) {
            assignCount.disabled = false;
            assignCount.required = true;
        }
        if (assignPresetSelect) {
            assignPresetSelect.disabled = true;
            assignPresetSelect.required = false;
        }

        if (submitBtn) {
            submitBtn.innerHTML = '<span>🚀 Generează Test</span>';
        }
    }
}
window.setAssignMode = setAssignMode;

async function populateAssignPresetDropdown() {
    const select = document.getElementById('assign-preset-select');
    if (!select) return;

    if (!presetTestsData || presetTestsData.length === 0) {
        try {
            await loadPresetTests();
        } catch (e) {
            console.error('Error loading preset tests for dropdown:', e);
        }
    }

    const currentVal = select.value;
    select.innerHTML = '<option value="">-- Alege un test predefinit --</option>';

    (presetTestsData || []).forEach(pt => {
        const qCount = Array.isArray(pt.questions_ids) ? pt.questions_ids.length : 0;
        const opt = document.createElement('option');
        opt.value = pt.id;
        opt.textContent = `${pt.title} (${pt.exam_type || 'Diverse'} - ${qCount} întrebări)`;
        if (String(pt.id) === String(currentVal)) opt.selected = true;
        select.appendChild(opt);
    });

    onAssignPresetChange();
}
window.populateAssignPresetDropdown = populateAssignPresetDropdown;

function onAssignPresetChange() {
    const select = document.getElementById('assign-preset-select');
    const summaryCard = document.getElementById('assign-preset-summary-card');
    if (!select || !summaryCard) return;

    const presetId = select.value;
    if (!presetId) {
        summaryCard.style.display = 'none';
        summaryCard.innerHTML = '';
        return;
    }

    const pt = (presetTestsData || []).find(p => String(p.id) === String(presetId));
    if (!pt) {
        summaryCard.style.display = 'none';
        return;
    }

    const qCount = Array.isArray(pt.questions_ids) ? pt.questions_ids.length : 0;
    const timeLimitStr = pt.time_limit_minutes > 0 ? `${pt.time_limit_minutes} min` : 'Nelimitat';

    summaryCard.style.display = 'block';
    summaryCard.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; flex-wrap: wrap; gap: 8px;">
            <span style="font-weight: 800; font-size: 13.5px; color: #fff;">${escapeHtml(pt.title)}</span>
            <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                <span class="badge" style="background: rgba(124, 106, 255, 0.2); color: var(--accent-purple); font-weight: 700; font-size: 11px;">${escapeHtml(pt.exam_type || 'Diverse')}</span>
                <span class="badge" style="background: rgba(56, 189, 248, 0.2); color: #38bdf8; font-weight: 700; font-size: 11px;">${qCount} întrebări</span>
                <span class="badge" style="background: rgba(52, 211, 153, 0.2); color: #34d399; font-weight: 700; font-size: 11px;">⏱️ ${timeLimitStr}</span>
            </div>
        </div>
        ${pt.description ? `<p style="font-size: 12px; color: var(--text-secondary); margin: 4px 0 0 0; line-height: 1.4;">${escapeHtml(pt.description)}</p>` : ''}
    `;
}
window.onAssignPresetChange = onAssignPresetChange;

function openAssignTestModal(username) {
    if (username) {
        document.getElementById('assign-username').value = username;
        document.getElementById('assign-student-name').value = username;
        fetchStudentQuestionStatus(username).catch(() => {});
    }

    manuallySelectedQuestions.clear();
    const statusEl = document.getElementById('manual-selection-status');
    if (statusEl) statusEl.innerText = 'Nicio întrebare selectată.';

    // Reset assign mode to dynamic by default
    setAssignMode('dynamic');

    // Prepopulate preset tests dropdown
    populateAssignPresetDropdown();

    // set default deadline tomorrow at 20:00 (24h)
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(20, 0, 0, 0);

    setDateTimeSelects('assign', tomorrow);
    updateAssignDeadlinePreview();

    document.getElementById('modal-assign').style.display = 'flex';
}

function closeAssignModal() {
    document.getElementById('modal-assign').style.display = 'none';
}

/* ==========================================================================
   SMART RECOVERY TEST (1-Click Personalized Homework)
   ========================================================================== */

async function openSmartRecoveryModal(username) {
    if (!username) {
        const nameEl = document.getElementById('situatie-detail-name');
        if (nameEl && nameEl.textContent) {
            username = nameEl.textContent.trim();
        }
    }
    if (!username || username === 'Nume') {
        showToast('Te rugăm să selectezi un elev din listă!', true);
        return;
    }

    const modal = document.getElementById('modal-smart-recovery');
    if (!modal) return;

    // Set student username
    document.getElementById('recovery-username').value = username;
    const badgeEl = document.getElementById('recovery-student-badge');
    if (badgeEl) badgeEl.textContent = `Elev: ${username}`;

    // Reset count to 15 (default recommended)
    setRecoveryCount(15);

    // Reset deadline to 48h
    setRecoveryQuickDeadline(2, 20);

    // Reset diagnostic summary to loading state
    const diagSummary = document.getElementById('recovery-diag-summary');
    if (diagSummary) {
        diagSummary.innerHTML = `
            <div style="display: flex; align-items: center; gap: 8px;">
                <span class="spinner" style="width: 14px; height: 14px; border-width: 2px;"></span>
                <span>Se analizează istoricul de rezolvări al elevului...</span>
            </div>
        `;
    }

    modal.style.display = 'flex';

    // Fetch student practice details asynchronously to display live diagnostic insight
    try {
        const res = await fetchWithToken(`/.netlify/functions/manage-practice?action=get_student_practice_details&student_username=${encodeURIComponent(username)}`);
        if (res.ok) {
            const data = await res.json();
            const practiceQs = data.details || data.questions || [];
            
            const wrongIdSet = new Set();
            const subcatStatsMap = {};

            practiceQs.forEach(pq => {
                if (!pq) return;
                const isWrong = (pq.status === 'GRESIT' || pq.status === 'wrong' || (!pq.isCorrect && !pq.isAssigned));
                const isMastered = (pq.isCorrect === true || pq.status === 'CORECT' || pq.mastery_level >= 2);
                if (isWrong && !isMastered && pq.id !== undefined) {
                    wrongIdSet.add(Number(pq.id));
                }
                if (pq.subcategory && !pq.isAssigned) {
                    if (!subcatStatsMap[pq.subcategory]) subcatStatsMap[pq.subcategory] = { seen: 0, correct: 0 };
                    subcatStatsMap[pq.subcategory].seen++;
                    if (isMastered) subcatStatsMap[pq.subcategory].correct++;
                }
            });

            let weakSubcats = new Set();
            Object.entries(subcatStatsMap).forEach(([sub, st]) => {
                if (st.seen >= 2 && (st.correct / st.seen) < 0.5) {
                    weakSubcats.add(sub);
                }
            });

            // Also check test resultsData for wrong questions if available
            const target = username.toLowerCase().trim();
            const studentResults = (resultsData || []).filter(r => {
                const u = (r.student_username || '').toLowerCase().trim();
                const n = (r.student_name || '').toLowerCase().trim();
                return (u === target || n === target);
            });

            studentResults.forEach(r => {
                if (Array.isArray(r.wrong_question_ids)) {
                    r.wrong_question_ids.forEach(wId => wrongIdSet.add(Number(wId)));
                }
            });

            const unmasteredWrongCount = wrongIdSet.size;

            if (diagSummary) {
                if (unmasteredWrongCount > 0 || weakSubcats.size > 0) {
                    diagSummary.innerHTML = `
                        📊 <strong>Diagnostic detectat:</strong> Elevul are <strong>${unmasteredWrongCount}</strong> întrebări greșite sau nemasterizate în istoric ${weakSubcats.size > 0 ? `și <strong>${weakSubcats.size}</strong> subcategorii identificate cu acuratețe redusă` : ''}. Algoritmul va prioritiza remedierea acestora.
                    `;
                } else {
                    diagSummary.innerHTML = `
                        ✨ <strong>Diagnostic detectat:</strong> Elevul stăpânește bine materia lucrată anterior! Algoritmul va include preponderent întrebări noi de nivel mediu și greu pentru a stimula progresul.
                    `;
                }
            }
        } else if (diagSummary) {
            diagSummary.innerHTML = `
                🎯 <strong>Pregătit:</strong> Algoritmul va extrage automat proporția optimă de 50% greșeli + 30% capitole slabe + 20% progres la generare.
            `;
        }
    } catch (e) {
        if (diagSummary) {
            diagSummary.innerHTML = `
                🎯 <strong>Pregătit:</strong> Algoritmul va extrage automat proporția optimă de 50% greșeli + 30% capitole slabe + 20% progres la generare.
            `;
        }
    }
}
window.openSmartRecoveryModal = openSmartRecoveryModal;

function closeSmartRecoveryModal() {
    const modal = document.getElementById('modal-smart-recovery');
    if (modal) modal.style.display = 'none';
}
window.closeSmartRecoveryModal = closeSmartRecoveryModal;

function setRecoveryCount(count) {
    const hidden = document.getElementById('recovery-count');
    if (hidden) hidden.value = count;

    [10, 15, 20].forEach(n => {
        const pill = document.getElementById(`pill-count-${n}`);
        if (pill) {
            if (n === count) {
                pill.classList.add('active');
                pill.style.borderColor = 'rgba(245, 158, 11, 0.6)';
                pill.style.background = 'rgba(245, 158, 11, 0.15)';
                pill.style.color = '#f59e0b';
            } else {
                pill.classList.remove('active');
                pill.style.borderColor = 'rgba(255, 255, 255, 0.1)';
                pill.style.background = 'rgba(255, 255, 255, 0.03)';
                pill.style.color = 'var(--text-primary)';
            }
        }
        const radio = document.querySelector(`input[name="recovery-count-radio"][value="${n}"]`);
        if (radio) radio.checked = (n === count);
    });
}
window.setRecoveryCount = setRecoveryCount;

function setRecoveryQuickDeadline(daysFromNow, hour) {
    const d = new Date();
    d.setDate(d.getDate() + daysFromNow);
    d.setHours(hour, 0, 0, 0);

    const iso = d.toISOString();
    const hidden = document.getElementById('recovery-deadline-iso');
    if (hidden) hidden.value = iso;

    const preview = document.getElementById('recovery-deadline-preview');
    if (preview) {
        preview.innerHTML = `📅 Termen: <strong>${formatEuropeanDateTime(iso)}</strong>`;
    }

    const btn24 = document.getElementById('dl-btn-24');
    const btn48 = document.getElementById('dl-btn-48');
    const btnSun = document.getElementById('dl-btn-sun');

    if (btn24) {
        btn24.style.borderColor = daysFromNow === 1 ? 'rgba(245, 158, 11, 0.5)' : '';
        btn24.style.background = daysFromNow === 1 ? 'rgba(245, 158, 11, 0.15)' : '';
        btn24.style.color = daysFromNow === 1 ? '#f59e0b' : '';
    }
    if (btn48) {
        btn48.style.borderColor = daysFromNow === 2 ? 'rgba(245, 158, 11, 0.5)' : '';
        btn48.style.background = daysFromNow === 2 ? 'rgba(245, 158, 11, 0.15)' : '';
        btn48.style.color = daysFromNow === 2 ? '#f59e0b' : '';
    }
    if (btnSun) {
        btnSun.style.borderColor = '';
        btnSun.style.background = '';
        btnSun.style.color = '';
    }
}
window.setRecoveryQuickDeadline = setRecoveryQuickDeadline;

function setRecoverySundayDeadline() {
    const d = new Date();
    const currentDay = d.getDay(); // 0 is Sunday
    let daysToAdd = (7 - currentDay) % 7;
    if (daysToAdd === 0 && d.getHours() >= 18) {
        daysToAdd = 7;
    } else if (daysToAdd === 0) {
        daysToAdd = 7;
    }
    d.setDate(d.getDate() + daysToAdd);
    d.setHours(20, 0, 0, 0);

    const iso = d.toISOString();
    const hidden = document.getElementById('recovery-deadline-iso');
    if (hidden) hidden.value = iso;

    const preview = document.getElementById('recovery-deadline-preview');
    if (preview) {
        preview.innerHTML = `📅 Termen: <strong>${formatEuropeanDateTime(iso)}</strong> (Duminică)`;
    }

    const btn24 = document.getElementById('dl-btn-24');
    const btn48 = document.getElementById('dl-btn-48');
    const btnSun = document.getElementById('dl-btn-sun');

    if (btn24) { btn24.style.borderColor = ''; btn24.style.background = ''; btn24.style.color = ''; }
    if (btn48) { btn48.style.borderColor = ''; btn48.style.background = ''; btn48.style.color = ''; }
    if (btnSun) {
        btnSun.style.borderColor = 'rgba(245, 158, 11, 0.5)';
        btnSun.style.background = 'rgba(245, 158, 11, 0.15)';
        btnSun.style.color = '#f59e0b';
    }
}
window.setRecoverySundayDeadline = setRecoverySundayDeadline;

async function handleSmartRecoverySubmit(e) {
    e.preventDefault();
    const username = (document.getElementById('recovery-username').value || '').trim();
    const targetLength = parseInt(document.getElementById('recovery-count').value, 10) || 15;
    const examType = document.getElementById('recovery-exam-type').value || 'Diverse';
    const deadline = document.getElementById('recovery-deadline-iso').value;

    if (!username) {
        showToast('Numele elevului lipsește!', true);
        return;
    }

    if (!deadline) {
        showToast('Selectează un termen limită!', true);
        return;
    }

    const btn = document.getElementById('btn-submit-recovery');
    const origText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner" style="width: 16px; height: 16px; border-width: 2px;"></span> <span>Generare inteligentă în curs...</span>`;

    try {
        const res = await fetchWithToken(API_ASSIGNED_TESTS, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                action: 'generate_recovery_test',
                student_username: username,
                target_length: targetLength,
                exam_type: examType,
                deadline: deadline
            })
        });

        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || 'Eroare la generarea temei de recuperare');
        }

        currentDraftTest = await res.json();
        closeSmartRecoveryModal();
        previewAssignedTest(null, currentDraftTest);
        showToast('⚡ Temă inteligentă de recuperare generată! Verifică întrebările și apasă Trimite.');
    } catch (err) {
        showToast('Eroare: ' + err.message, true);
    } finally {
        btn.disabled = false;
        btn.innerHTML = origText;
    }
}
window.handleSmartRecoverySubmit = handleSmartRecoverySubmit;

function openEditDeadlineModal(testId, currentDeadlineIso, username) {
    document.getElementById('edit-deadline-test-id').value = testId;
    document.getElementById('edit-deadline-student-username').value = username || '';

    const test = assignedTestsData.find(t => String(t.id) === String(testId));
    const infoEl = document.getElementById('edit-deadline-info');
    if (infoEl) {
        const cat = test ? test.exam_type : 'Temă';
        const qCount = test ? (test.target_length || (test.questions_ids ? test.questions_ids.length : 0)) : 0;
        infoEl.innerHTML = `<span>👤 Elev: <strong>${escapeHtml(username)}</strong> • Test: <strong>${escapeHtml(cat)}</strong> (${qCount} întrebări)</span>`;
    }

    const curDate = currentDeadlineIso ? new Date(currentDeadlineIso) : new Date();
    setDateTimeSelects('edit-deadline', curDate);
    updateEditDeadlinePreview();

    document.getElementById('modal-edit-deadline').style.display = 'flex';
}
window.openEditDeadlineModal = openEditDeadlineModal;

function closeEditDeadlineModal() {
    document.getElementById('modal-edit-deadline').style.display = 'none';
}
window.closeEditDeadlineModal = closeEditDeadlineModal;

async function handleEditDeadlineSubmit(e) {
    e.preventDefault();
    const testId = document.getElementById('edit-deadline-test-id').value;
    const username = document.getElementById('edit-deadline-student-username').value;
    const deadlineIso = getDateTimeFromSelects('edit-deadline');

    if (!deadlineIso) {
        showToast('Te rugăm să selectezi o dată și o oră valide!', true);
        return;
    }

    const btn = document.getElementById('btn-save-edit-deadline');
    btn.disabled = true;
    btn.textContent = 'Se actualizează...';

    try {
        const res = await fetchWithToken(API_ASSIGNED_TESTS, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                action: 'update_deadline',
                id: testId,
                deadline: deadlineIso
            })
        });

        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || 'Eroare la actualizarea termenului');
        }

        showToast('Termenul temei a fost actualizat cu succes!');
        closeEditDeadlineModal();

        // Refresh assigned tests data
        const asRes = await fetchWithToken(API_ASSIGNED_TESTS);
        if (asRes.ok) {
            assignedTestsData = await asRes.json();
        }
        if (username) {
            openSituatieDetail(username);
        }
    } catch (err) {
        showToast(err.message || 'Eroare la salvare', true);
    } finally {
        btn.disabled = false;
        btn.textContent = 'Salvează Termenul Nou';
    }
}
window.handleEditDeadlineSubmit = handleEditDeadlineSubmit;

function viewResultDetails(id) {
    return openDetailsModal(id);
}


document.getElementById('assign-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('assign-username').value;
    const deadline = getDateTimeFromSelects('assign');

    if (!deadline) {
        showToast('Te rugăm să selectezi data și ora termenului limită!', true);
        return;
    }

    const btn = document.getElementById('btn-assign-save');

    // Handle Preset Test assignment mode
    if (currentAssignMode === 'preset') {
        const presetId = document.getElementById('assign-preset-select').value;
        if (!presetId) {
            showToast('Te rugăm să alegi un test predefinit din listă!', true);
            return;
        }
        const preset = (presetTestsData || []).find(p => String(p.id) === String(presetId));
        if (!preset) {
            showToast('Testul predefinit selectat nu a fost găsit!', true);
            return;
        }
        if (!Array.isArray(preset.questions_ids) || preset.questions_ids.length === 0) {
            showToast('Acest test predefinit nu conține întrebări!', true);
            return;
        }

        currentDraftTest = {
            student_username: username,
            exam_type: preset.exam_type || 'Diverse',
            target_length: preset.questions_ids.length,
            deadline: deadline,
            questions_ids: [...preset.questions_ids],
            preset_id: preset.id,
            title: preset.title,
            is_preset: true,
            draft: true
        };

        closeAssignModal();
        previewAssignedTest(null, currentDraftTest);
        return;
    }

    // Handle Dynamic Test assignment mode
    const category = document.getElementById('assign-category').value;
    const count = parseInt(document.getElementById('assign-count').value);

    btn.disabled = true;
    btn.innerText = "Se generează...";

    try {
        const res = await fetchWithToken(API_ASSIGNED_TESTS, {
            method: 'POST',
            body: JSON.stringify({
                student_username: username,
                exam_type: category,
                target_length: count,
                deadline: deadline,
                preselected_ids: Array.from(manuallySelectedQuestions),
                draft: true // DO NOT INSERT YET
            })
        });

        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || 'Eroare necunoscută');
        }

        currentDraftTest = await res.json();
        closeAssignModal();
        previewAssignedTest(null, currentDraftTest);

    } catch (err) {
        showToast('Eroare: ' + err.message, true);
    } finally {
        btn.disabled = false;
        btn.innerText = "Generează Test";
    }
});

async function saveDraftTest() {
    if (!currentDraftTest) return;
    const btn = document.getElementById('btn-send-draft');
    if (btn) { btn.disabled = true; btn.innerText = "Se trimite..."; }

    try {
        const res = await fetchWithToken(API_ASSIGNED_TESTS, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                save_draft: true,
                ...currentDraftTest
            })
        });

        if (!res.ok) throw new Error('Eroare la salvare');
        showToast('Testul a fost trimis elevului cu succes!');
        closePreviewModal();
        await loadSituatie();
        if (document.getElementById('situatie-detail-view').style.display === 'block') {
            const username = (document.getElementById('assign-username') && document.getElementById('assign-username').value) || (currentDraftTest && currentDraftTest.student_username);
            if (username) openSituatieDetail(username);
        }
    } catch (e) {
        showToast(e.message, true);
    } finally {
        if (btn) { btn.disabled = false; btn.innerText = "Trimite Testul Elevului"; }
    }
}


function setAssignedPreviewFilter(filter) {
    currentAssignedFilter = filter;
    renderPreviewTest(currentlyPreviewedTestQuestions, currentlyPreviewedTestObj);
}
window.setAssignedPreviewFilter = setAssignedPreviewFilter;

async function previewAssignedTest(id, draftTest = null) {
    let test;
    if (draftTest) {
        test = draftTest;
        currentlyPreviewedTestId = 'draft';
        isPreviewingDraft = true;
    } else {
        test = assignedTestsData.find(t => t.id === id);
        currentlyPreviewedTestId = id;
        isPreviewingDraft = false;
    }
    if (!test) return;

    const list = document.getElementById('preview-test-list');
    list.innerHTML = '<div class="spinner" style="margin: 20px auto;"></div>';
    document.getElementById('modal-preview-test').style.display = 'flex';

    const targetStudentUsername = (test && test.student_username)
        || (currentDraftTest && currentDraftTest.student_username)
        || (document.getElementById('assign-username')?.value || '')
        || (document.getElementById('recovery-username')?.value || '');

    // Update Modal Header Title
    const titleEl = document.querySelector('#modal-preview-test h2');
    if (titleEl) {
        if (isPreviewingDraft) {
            if (test.is_smart_recovery) {
                titleEl.innerHTML = `⚡ Previzualizare Temă Recuperare: <span class="gradient-text">${escapeHtml(targetStudentUsername || '')}</span>`;
            } else if (targetStudentUsername) {
                titleEl.innerHTML = `Vizualizare Întrebări (Draft: <span class="gradient-text">${escapeHtml(targetStudentUsername)}</span>)`;
            } else {
                titleEl.textContent = 'Vizualizare Întrebări (Draft)';
            }
        } else if (test.student_username) {
            titleEl.textContent = `Status & Răspunsuri Temă: ${test.student_username}`;
        } else {
            titleEl.textContent = 'Vizualizare Întrebări Test Asignat';
        }
    }

    // Insert Save Button if Draft
    let actionDiv = document.getElementById('preview-actions');
    if (!actionDiv) {
        actionDiv = document.createElement('div');
        actionDiv.id = 'preview-actions';
        actionDiv.style.marginTop = '20px';
        actionDiv.style.textAlign = 'right';
        document.getElementById('modal-preview-test').querySelector('.modal-content').appendChild(actionDiv);
    }
    if (isPreviewingDraft) {
        actionDiv.innerHTML = `<button id="btn-send-draft" class="btn btn-primary" style="font-size:16px; padding:10px 20px;" onclick="saveDraftTest()">Trimite Testul Elevului</button>`;
        actionDiv.style.display = 'block';
    } else {
        actionDiv.style.display = 'none';
    }

    // Extract questions & preload student status
    const promises = [];
    if (questionsData.length === 0 || (Array.isArray(test.questions_ids) && test.questions_ids.some(qid => !questionsData.some(q => String(q.id) === String(qid))))) {
        promises.push(loadQuestions());
    }
    if (targetStudentUsername && !studentQuestionStatusCache.has(targetStudentUsername.toLowerCase().trim())) {
        promises.push(fetchStudentQuestionStatus(targetStudentUsername));
    }
    if (promises.length > 0) {
        try {
            await Promise.all(promises);
        } catch (e) {
            console.error('Error preloading questions / student status:', e);
        }
    }

    const orderedIds = (Array.isArray(test.progress_questions_order) && test.progress_questions_order.length > 0 && !isPreviewingDraft)
        ? test.progress_questions_order
        : (test.questions_ids || []);
    let testQs = orderedIds.map(qid => questionsData.find(q => String(q.id) === String(qid))).filter(Boolean);
    if ((!Array.isArray(test.progress_questions_order) || test.progress_questions_order.length === 0) &&
        Array.isArray(test.current_answers) && test.current_answers.length > 0 && !isPreviewingDraft) {
        // Legacy in-progress fallback: fetch-questions sorted by difficulty prior to Phase 1
        const diffWeight = { 'easy': 1, 'medium': 2, 'hard': 3 };
        testQs = [...testQs].sort((a, b) => (diffWeight[a.difficulty || 'medium'] || 2) - (diffWeight[b.difficulty || 'medium'] || 2));
    }

    currentlyPreviewedTestObj = test;
    currentlyPreviewedTestQuestions = testQs;
    currentAssignedFilter = 'all';

    renderPreviewTest(testQs, test);
}

function renderPreviewTest(testQs, test = null) {
    const list = document.getElementById('preview-test-list');
    list.innerHTML = '';

    if (testQs.length === 0) {
        list.innerHTML = '<p style="color:var(--text-secondary); padding:20px; text-align:center;">Testul nu conține nicio întrebare validă.</p>';
        return;
    }

    const hasAnswers = test && test.current_answers && Array.isArray(test.current_answers);

    const targetUsername = (test && test.student_username)
        || (currentDraftTest && currentDraftTest.student_username)
        || (document.getElementById('assign-username')?.value || '')
        || (document.getElementById('recovery-username')?.value || '');
    const lowerUser = targetUsername ? targetUsername.toLowerCase().trim() : '';
    const studentStatusMap = targetUsername ? getStudentQuestionStatus(targetUsername) : {};
    const currentlyAssignedSet = (lowerUser && studentAssignedSetCache.has(lowerUser))
        ? studentAssignedSetCache.get(lowerUser)
        : new Set();

    // Smart Recovery Summary Banner for Draft Preview
    if (isPreviewingDraft && test && (test.is_smart_recovery || test.recovery_meta)) {
        const meta = test.recovery_meta || {};
        const wrongCnt = meta.from_wrong_count || meta.actual_wrong_count || 0;
        const weakCnt = meta.from_weak_count || meta.actual_weak_count || 0;
        const newCnt = meta.from_new_count || meta.actual_new_count || 0;

        const recoveryBanner = document.createElement('div');
        recoveryBanner.style.cssText = 'background: linear-gradient(135deg, rgba(245, 158, 11, 0.12), rgba(124, 106, 255, 0.12)); border: 1px solid rgba(245, 158, 11, 0.4); border-radius: 12px; padding: 14px 18px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; width: 100%; box-sizing: border-box;';
        recoveryBanner.innerHTML = `
            <div>
                <div style="font-size: 15px; font-weight: 700; color: #fff; display: flex; align-items: center; gap: 8px;">
                    <span>⚡</span> <span>Compoziție Temă Inteligentă de Recuperare: <strong style="color: #f59e0b;">${escapeHtml(test.student_username || '')}</strong></span>
                </div>
                <div style="font-size: 12px; color: var(--text-secondary); margin-top: 4px;">
                    Termen limită: <strong style="color: #f59e0b;">${formatEuropeanDateTime(test.deadline)}</strong> • Rețetă automată: 50% greșeli + 30% capitole slabe + 20% progres
                </div>
            </div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
                <span class="badge" style="background:rgba(239,68,68,0.2); color:#f87171; border:1px solid rgba(239,68,68,0.4); font-weight:700;">❌ ${wrongCnt} Greșeli Reciclate</span>
                <span class="badge" style="background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid rgba(245,158,11,0.4); font-weight:700;">⚠️ ${weakCnt} Capitole Slabe</span>
                <span class="badge" style="background:rgba(56,189,248,0.2); color:#38bdf8; border:1px solid rgba(56,189,248,0.4); font-weight:700;">🆕 ${newCnt} Progres Nou</span>
            </div>
        `;
        list.appendChild(recoveryBanner);
    } else if (isPreviewingDraft && targetUsername) {
        // Standard Draft Composition Banner
        let draftWrong = 0;
        let draftCorrect = 0;
        let draftAssigned = 0;
        let draftNew = 0;

        testQs.forEach(q => {
            const qIdNum = Number(q.id);
            const st = studentStatusMap[q.id] || studentStatusMap[qIdNum] || 'NOU';
            const isPending = currentlyAssignedSet.has(qIdNum);
            if (st === 'GRESIT') draftWrong++;
            else if (st === 'CORECT') draftCorrect++;
            else if (st === 'ASIGNAT' || isPending) draftAssigned++;
            else draftNew++;
        });

        const draftBanner = document.createElement('div');
        draftBanner.style.cssText = 'background: linear-gradient(135deg, rgba(124, 106, 255, 0.12), rgba(56, 189, 248, 0.08)); border: 1px solid rgba(124, 106, 255, 0.35); border-radius: 12px; padding: 14px 18px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; width: 100%; box-sizing: border-box;';
        draftBanner.innerHTML = `
            <div>
                <div style="font-size: 15px; font-weight: 700; color: #fff; display: flex; align-items: center; gap: 8px;">
                    <span>📋</span> <span>Compoziție Test pentru Elev: <strong style="color: var(--accent-purple);">${escapeHtml(targetUsername)}</strong></span>
                </div>
                <div style="font-size: 12px; color: var(--text-secondary); margin-top: 4px;">
                    Verifică starea întrebărilor înainte de trimitere (${testQs.length} întrebări generate)
                </div>
            </div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
                ${draftWrong > 0 ? `<span class="badge" style="background:rgba(239,68,68,0.2); color:#f87171; border:1px solid rgba(239,68,68,0.4); font-weight:700;">❌ ${draftWrong} Greșite</span>` : ''}
                ${draftCorrect > 0 ? `<span class="badge" style="background:rgba(52,211,153,0.2); color:#34d399; border:1px solid rgba(52,211,153,0.4); font-weight:700;">✅ ${draftCorrect} Corecte</span>` : ''}
                ${draftAssigned > 0 ? `<span class="badge" style="background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid rgba(245,158,11,0.4); font-weight:700;">⏳ ${draftAssigned} Asignate</span>` : ''}
                <span class="badge" style="background:rgba(255,255,255,0.08); color:var(--text-secondary); border:1px solid rgba(255,255,255,0.18); font-weight:700;">🆕 ${draftNew} Noi</span>
            </div>
        `;
        list.appendChild(draftBanner);
    }

    // Summary Header Banner & Filter Tabs for Assigned Tests
    if (test && !isPreviewingDraft) {
        let answeredCount = 0;
        let correctCount = 0;

        testQs.forEach((q, idx) => {
            const a = hasAnswers ? test.current_answers[idx] : null;
            if (a !== null && a !== undefined) {
                answeredCount++;
                if (a === q.correct_index) correctCount++;
            }
        });

        const wrongCount = answeredCount - correctCount;
        const totalCount = testQs.length;
        const unansweredCount = totalCount - answeredCount;
        const pct = totalCount > 0 ? Math.round((answeredCount / totalCount) * 100) : 0;

        const banner = document.createElement('div');
        banner.style.cssText = 'background: rgba(124, 106, 255, 0.12); border: 1px solid var(--accent-purple); border-radius: 10px; padding: 14px 18px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; width: 100%; box-sizing: border-box;';
        banner.innerHTML = `
            <div>
                <div style="font-size: 16px; font-weight: 700; color: #fff; display: flex; align-items: center; gap: 8px;">
                    <span>📝</span> Progres Temă Elev: <strong style="color: var(--accent-purple);">${escapeHtml(test.student_username || '')}</strong>
                </div>
                <div style="font-size: 12px; color: var(--text-secondary); margin-top: 4px;">
                    Test ${escapeHtml(test.exam_type || '')} • Termen: <strong>${formatEuropeanDateTime(test.deadline)}</strong>
                </div>
            </div>
            <div style="text-align: right;">
                <div style="font-size: 18px; font-weight: 800; color: #fff; font-family: var(--font-code);">
                    ${answeredCount} / ${totalCount} <span style="font-size: 13px; font-weight: 500; color: var(--text-secondary);">răspunsuri salvate (${pct}%)</span>
                </div>
                <div style="font-size: 12px; margin-top: 2px;">
                    ${answeredCount > 0 
                        ? `<span style="color: var(--accent-green); font-weight: 700;">✓ ${correctCount} Corecte</span> &nbsp;•&nbsp; <span style="color: var(--accent-red); font-weight: 700;">✗ ${wrongCount} Greșite</span>`
                        : '<span style="color: var(--text-muted);">Elevul nu a început încă rezolvarea</span>'}
                </div>
            </div>
        `;
        list.appendChild(banner);

        // Filter tabs bar (identical styling to results modal)
        const tabsBar = document.createElement('div');
        tabsBar.style.cssText = 'display: flex; gap: 10px; margin-bottom: 18px; flex-wrap: wrap;';
        tabsBar.innerHTML = `
            <button class="btn btn-secondary details-filter-btn ${currentAssignedFilter === 'all' ? 'active' : ''}" onclick="setAssignedPreviewFilter('all')">Toate ( ${totalCount} )</button>
            <button class="btn btn-secondary details-filter-btn ${currentAssignedFilter === 'wrong' ? 'active' : ''}" style="border-color: rgba(248, 113, 113, 0.4);" onclick="setAssignedPreviewFilter('wrong')">❌ Greșite ( ${wrongCount} )</button>
            <button class="btn btn-secondary details-filter-btn ${currentAssignedFilter === 'correct' ? 'active' : ''}" style="border-color: rgba(52, 211, 153, 0.4);" onclick="setAssignedPreviewFilter('correct')">✔️ Corecte ( ${correctCount} )</button>
            <button class="btn btn-secondary details-filter-btn ${currentAssignedFilter === 'unanswered' ? 'active' : ''}" style="border-color: rgba(255, 255, 255, 0.2);" onclick="setAssignedPreviewFilter('unanswered')">⏳ Necompletate ( ${unansweredCount} )</button>
        `;
        list.appendChild(tabsBar);
    }

    let renderedCardsCount = 0;

    testQs.forEach((q, idx) => {
        const studentAns = (hasAnswers && test.current_answers[idx] !== undefined) ? test.current_answers[idx] : null;
        const isAnswered = (studentAns !== null && studentAns !== undefined);
        const isStudentCorrect = isAnswered && (studentAns === q.correct_index);

        // Apply tab filter if viewing an assigned test in progress
        if (test && !isPreviewingDraft) {
            if (currentAssignedFilter === 'wrong' && (!isAnswered || isStudentCorrect)) return;
            if (currentAssignedFilter === 'correct' && (!isAnswered || !isStudentCorrect)) return;
            if (currentAssignedFilter === 'unanswered' && isAnswered) return;
        }

        renderedCardsCount++;

        const card = document.createElement('div');
        // Card styling: exact match with viewResultDetails
        let cardClass = 'detail-card';
        if (test && !isPreviewingDraft && isAnswered) {
            cardClass += isStudentCorrect ? ' correct' : ' wrong';
        }
        card.className = cardClass;
        card.style.overflow = 'hidden';
        card.style.flexShrink = '0';
        card.style.width = '100%';
        card.style.boxSizing = 'border-box';
        card.style.marginBottom = '14px';

        const R = window.AcaDeRenderer;
        const formattedCode = formatCodeText(q.code);
        const codeHtml = formattedCode ? `<div class="detail-code">${R ? R.renderCodeBlockHtml(formattedCode, { subcategory: q.subcategory }) : `<pre style="margin:0;">${escapeHtml(formattedCode)}</pre>`}</div>` : '';
        const qImgs = parseImageUrls(q.image_url);
        const imageHtml = qImgs.length > 0 ? `
            <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; margin:10px auto; text-align:center; width:100%;">
                ${qImgs.map(u => `<img src="${escapeHtml(u)}" style="max-height:180px; border-radius:8px; max-width:100%; display:block; margin:0 auto; box-shadow:0 4px 10px rgba(0,0,0,0.3); cursor:zoom-in;" onclick="openAdminLightbox(this.src)" title="Click pentru mărire">`).join('')}
            </div>` : '';

        const diffMap = { easy: 'Ușoară', medium: 'Medie', hard: 'Grea' };
        const diffLabel = diffMap[q.difficulty] || q.difficulty || 'Normal';

        // Right side badge in header
        let statusBadge = '';
        if (test && !isPreviewingDraft) {
            if (isAnswered) {
                statusBadge = isStudentCorrect
                    ? `<span class="score-badge score-excellent" style="padding: 4px 12px; font-size: 12px;">✔️ Corect</span>`
                    : `<span class="score-badge score-low" style="padding: 4px 12px; font-size: 12px;">❌ Greșit</span>`;
            } else {
                statusBadge = `<span class="score-badge" style="background:rgba(255,255,255,0.08); color:var(--text-muted); padding: 4px 12px; font-size: 12px;">⏳ Necompletat</span>`;
            }
        } else if (isPreviewingDraft && targetUsername) {
            const qIdNum = Number(q.id);
            const st = studentStatusMap[q.id] || studentStatusMap[qIdNum] || 'NOU';
            const isCurrentlyPending = currentlyAssignedSet.has(qIdNum);

            if (st === 'GRESIT') {
                statusBadge = `<span class="score-badge score-low" style="padding: 4px 12px; font-size: 12px; font-weight: 700; border-radius: 6px;">❌ Greșit de elev</span>`;
            } else if (st === 'CORECT') {
                statusBadge = `<span class="score-badge score-excellent" style="padding: 4px 12px; font-size: 12px; font-weight: 700; border-radius: 6px;">✅ Corect anterior</span>`;
            } else if (st === 'ASIGNAT' || isCurrentlyPending) {
                statusBadge = `<span class="score-badge" style="background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid rgba(245,158,11,0.4); padding: 4px 12px; font-size: 12px; font-weight: 700; border-radius: 6px;">⏳ În altă temă activă</span>`;
            } else {
                statusBadge = `<span class="score-badge" style="background:rgba(255,255,255,0.08); color:var(--text-secondary); border:1px solid rgba(255,255,255,0.15); padding: 4px 12px; font-size: 12px; font-weight: 700; border-radius: 6px;">🆕 Neîntâlnit (Nou)</span>`;
            }
        }

        let opts = [];
        if (Array.isArray(q.options)) {
            opts = q.options;
        } else if (typeof q.options === 'string') {
            try { opts = JSON.parse(q.options); } catch (e) { opts = []; }
        } else if (Array.isArray(q.options_json)) {
            opts = q.options_json;
        } else if (typeof q.options_json === 'string') {
            try { opts = JSON.parse(q.options_json); } catch (e) { opts = []; }
        }
        if (!Array.isArray(opts)) opts = [];

        let optsHtml = '';
        let hintHtml = '';

        if (test && !isPreviewingDraft) {
            if (isAnswered) {
                // Întrebări la care elevul a răspuns deja (similar ca în interfața rezultat test)
                const answeredOptCodeModes = (R && R.resolveOptionsCodeModes) ? R.resolveOptionsCodeModes(opts, q.type) : [];
                optsHtml = opts.map((optText, optIdx) => {
                    const isStudentChoice = studentAns === optIdx;
                    const isCorrectChoice = q.correct_index === optIdx;

                    let optClass = '';
                    let tagHtml = '';

                    if (isCorrectChoice) {
                        optClass = 'opt-correct';
                        tagHtml = `<span class="detail-opt-tag tag-correct">${isStudentChoice ? 'Ales de student (Corect)' : 'Răspuns Corect'}</span>`;
                    } else if (isStudentChoice && !isStudentCorrect) {
                        optClass = 'opt-wrong';
                        tagHtml = `<span class="detail-opt-tag tag-wrong">Ales de student (Incorect)</span>`;
                    }

                    const optLetter = String.fromCharCode(65 + optIdx);
                    const isCodeOpt = answeredOptCodeModes.length > optIdx ? answeredOptCodeModes[optIdx] : (R ? R.isCodeOption(optText, q.type) : false);
                    const optInner = R ? R.renderOptionHtml(optText, q.type, q.subcategory, isCodeOpt) : escapeHtml(optText);
                    return `
                        <div class="detail-opt ${optClass} ${isCodeOpt ? 'code-option' : ''}">
                            <span><strong>${optLetter}.</strong> ${optInner}</span>
                            ${tagHtml}
                        </div>
                    `;
                }).join('');
            } else {
                // Întrebări la care elevul NU a răspuns încă: profesorul vede toate variantele, cu răspunsul corect evidențiat
                const optCodeModes = (R && R.resolveOptionsCodeModes) ? R.resolveOptionsCodeModes(opts, q.type) : [];
                optsHtml = opts.map((optText, optIdx) => {
                    const isCorrectChoice = q.correct_index === optIdx;
                    let optClass = '';
                    let tagHtml = '';

                    if (isCorrectChoice) {
                        optClass = 'opt-correct';
                        tagHtml = `<span class="detail-opt-tag tag-correct">Răspuns Corect</span>`;
                    }

                    const optLetter = String.fromCharCode(65 + optIdx);
                    const isCodeOpt = optCodeModes.length > optIdx ? optCodeModes[optIdx] : (R ? R.isCodeOption(optText, q.type) : false);
                    const optInner = R ? R.renderOptionHtml(optText, q.type, q.subcategory, isCodeOpt) : escapeHtml(optText);
                    return `
                        <div class="detail-opt ${optClass} ${isCodeOpt ? 'code-option' : ''}">
                            <span><strong>${optLetter}.</strong> ${optInner}</span>
                            ${tagHtml}
                        </div>
                    `;
                }).join('');
            }

            if (q.hint || q.explanation) {
                const rawHint = q.hint || q.explanation;
                hintHtml = `<div style="margin-top:14px; font-size:13px; color:var(--text-secondary); background:rgba(255,255,255,0.03); padding:10px 14px; border-radius:6px; border-left:3px solid var(--accent-purple); line-height: 1.5;">💡 <em>${R ? R.renderRichTextHtml(rawHint) : escapeHtml(rawHint)}</em></div>`;
            }
        } else {
            // Mod Draft (înainte de trimitere test către elev)
            const optCodeModes = (R && R.resolveOptionsCodeModes) ? R.resolveOptionsCodeModes(opts, q.type) : [];
            optsHtml = opts.map((optText, optIdx) => {
                const isCorrectOpt = optIdx === q.correct_index;
                const isCodeOpt = optCodeModes.length > optIdx ? optCodeModes[optIdx] : (R ? R.isCodeOption(optText, q.type) : false);
                const optInner = R ? R.renderOptionHtml(optText, q.type, q.subcategory, isCodeOpt) : escapeHtml(optText);
                return `
                    <div class="detail-opt ${isCorrectOpt ? 'opt-correct' : ''} ${isCodeOpt ? 'code-option' : ''}">
                        <span><strong>${String.fromCharCode(65 + optIdx)}.</strong> ${optInner}</span>
                        ${isCorrectOpt ? '<span class="detail-opt-tag tag-correct">Răspuns Corect</span>' : ''}
                    </div>
                `;
            }).join('');
            if (q.hint || q.explanation) {
                const rawHint = q.hint || q.explanation;
                hintHtml = `<div style="margin-top:12px; font-size:12px; color:var(--text-secondary); background:rgba(255,255,255,0.03); padding:8px 12px; border-radius:6px; border-left:3px solid var(--accent-purple);">💡 <em>${R ? R.renderRichTextHtml(rawHint) : escapeHtml(rawHint)}</em></div>`;
            }
        }

        const origin = (test && test.recovery_meta && test.recovery_meta.question_origins) ? test.recovery_meta.question_origins[q.id] : null;
        let originBadge = '';
        if (origin === 'wrong') {
            originBadge = `<span class="badge" style="background:rgba(239,68,68,0.2); color:#f87171; border:1px solid rgba(239,68,68,0.4); font-weight:700;">❌ Recuperare Greșeală</span>`;
        } else if (origin === 'weak') {
            originBadge = `<span class="badge" style="background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid rgba(245,158,11,0.4); font-weight:700;">⚠️ Capitol Slab (${escapeHtml(q.subcategory || q.category || '')})</span>`;
        } else if (origin === 'new') {
            originBadge = `<span class="badge" style="background:rgba(56,189,248,0.2); color:#38bdf8; border:1px solid rgba(56,189,248,0.4); font-weight:700;">🆕 Progres Nou</span>`;
        }

        card.innerHTML = `
            <div class="detail-header" style="display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; flex-wrap: wrap;">
                <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                    <span style="font-weight: 800; color: var(--accent-purple); font-size: 15px; margin-right: 2px;">#${idx + 1}</span>
                    ${originBadge}
                    <span class="badge" style="background:rgba(255,255,255,0.06); color:var(--text-secondary); font-size: 11px;">DIFICULTATE: ${diffLabel.toUpperCase()}</span>
                    <span class="badge" style="background:rgba(255,255,255,0.08); font-size: 11px;">${escapeHtml(q.exam_type || 'Diverse')}</span>
                    <span class="badge" style="background:rgba(124,106,255,0.15); color:var(--accent-purple); font-weight:600; font-size: 11px;">${escapeHtml(q.category || '')}</span>
                    ${q.subcategory ? `<span class="badge" style="background:rgba(255,255,255,0.05); font-size: 11px;">${escapeHtml(q.subcategory)}</span>` : ''}
                    <span style="font-size: 11px; color: var(--text-muted); margin-left: 2px;">ID: #${q.id}</span>
                </div>
                <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0; margin-left: auto;">
                    ${statusBadge}
                    ${isPreviewingDraft ? `
                        <div class="preset-card-actions" style="margin-left: 0;">
                            <button type="button" class="preset-btn-swap" title="Schimbă aleatoriu cu altă întrebare din aceeași categorie" onclick="regenerateQuestion('${currentlyPreviewedTestId}', ${q.id})">
                                <span>♻️</span>
                                <span>Schimbă</span>
                            </button>
                            <button type="button" class="preset-btn-replace" title="Alege manual altă întrebare din banca de date" onclick="openManualReplaceModal('${currentlyPreviewedTestId}', ${q.id})">
                                <span>✏️</span>
                                <span>Înlocuiește</span>
                            </button>
                        </div>
                    ` : ''}
                </div>
            </div>
            <div class="q-text" style="margin-top:10px; font-size:15px; font-weight:600; color:var(--text-primary); white-space:pre-wrap; word-break:break-word;">${R ? R.renderRichTextHtml(q.text) : escapeHtml(formatQuestionText(q.text))}</div>
            ${codeHtml}
            ${imageHtml}
            <div style="margin-top:14px;">${optsHtml}</div>
            ${hintHtml}
        `;
        list.appendChild(card);
    });

    if (renderedCardsCount === 0) {
        const emptyDiv = document.createElement('div');
        emptyDiv.style.cssText = 'text-align:center; padding:30px; color:var(--text-secondary);';
        emptyDiv.textContent = 'Nicio întrebare găsită pentru filtrul selectat.';
        list.appendChild(emptyDiv);
    }
    
    if (window.AcaDeRenderer) window.AcaDeRenderer.enhanceContainer(list);
    else renderMath(list);
}

// Note: isReplacingForPreset is declared at module state level

window.openManualReplaceModal = async function (draftId, oldQuestionId) {
    isReplacingForPreset = false;
    replacingDraftId = draftId;
    replacingQuestionId = oldQuestionId;
    const modal = document.getElementById('modal-manual-replace');
    if (modal) modal.style.display = 'flex';
    const list = document.getElementById('manual-replace-list');

    // Sync category filter in modal with assign-category
    const assignCat = document.getElementById('assign-category') ? document.getElementById('assign-category').value : 'Diverse';
    const modalCat = document.getElementById('manual-replace-filter-cat');
    if (modalCat) modalCat.value = assignCat;

    const diffSelect = document.getElementById('manual-replace-filter-diff');
    if (diffSelect) diffSelect.value = 'Toate';

    if (!questionsData || questionsData.length === 0) {
        if (list) list.innerHTML = '<div style="text-align:center; padding: 40px;"><div class="spinner" style="margin: 0 auto 12px auto;"></div><p style="color:var(--text-secondary);">Se încarcă întrebările...</p></div>';
        try {
            await loadQuestions();
        } catch (e) {
            console.error('Eroare loadQuestions:', e);
            if (list) list.innerHTML = '<p style="color:var(--accent-red); text-align:center; padding: 30px;">Eroare la încărcarea întrebărilor.</p>';
            return;
        }
    }

    renderManualReplaceList();
};

function closeManualReplaceModal() {
    isReplacingForPreset = false;
    const m = document.getElementById('modal-manual-replace');
    if (m) m.style.display = 'none';
}
window.closeManualReplaceModal = closeManualReplaceModal;

window.updateManualReplaceSubcats = function() {
    const cat = document.getElementById('manual-replace-filter-subject').value;
    const subcatSelect = document.getElementById('manual-replace-filter-subcat');
    if (!subcatSelect) return;
    if (cat === 'Toate') {
        subcatSelect.style.display = 'none';
        subcatSelect.innerHTML = '<option value="Toate">Toate Subcategoriile</option>';
        return;
    }
    subcatSelect.style.display = 'block';
    subcatSelect.innerHTML = '<option value="Toate">Toate Subcategoriile</option>';
    if (subcategoriesMap[cat]) {
        subcategoriesMap[cat].forEach(s => {
            const opt = document.createElement('option');
            opt.value = s;
            opt.textContent = s;
            subcatSelect.appendChild(opt);
        });
    }
};

function loadMoreManualReplaceQuestions() {
    manualReplaceRenderLimit += 60;
    renderManualReplaceList(true);
}
window.loadMoreManualReplaceQuestions = loadMoreManualReplaceQuestions;

function renderManualReplaceList(isLoadMore = false) {
    const list = document.getElementById('manual-replace-list');
    if (!list) return;

    if (!isLoadMore) {
        manualReplaceRenderLimit = 60;
    }

    const searchTerm = (document.getElementById('manual-replace-search')?.value || '').toLowerCase().trim();
    const modalCat = document.getElementById('manual-replace-filter-cat');
    const examType = modalCat ? modalCat.value : (isReplacingForPreset
        ? (document.getElementById('preset-category')?.value || 'Diverse')
        : (document.getElementById('assign-category')?.value || 'Diverse'));
    
    const modalSubject = document.getElementById('manual-replace-filter-subject');
    const subject = modalSubject ? modalSubject.value : 'Toate';
    
    const modalSubcat = document.getElementById('manual-replace-filter-subcat');
    const subcat = modalSubcat ? modalSubcat.value : 'Toate';

    const modalDiff = document.getElementById('manual-replace-filter-diff');
    const diff = modalDiff ? modalDiff.value : 'Toate';

    const currentIds = isReplacingForPreset 
        ? new Set(Array.from(presetSelectedQuestions || []).map(n => Number(n)))
        : new Set(currentDraftTest ? (currentDraftTest.questions_ids || []).map(n => Number(n)) : []);

    let filtered = Array.isArray(questionsData) ? questionsData.filter(q => !currentIds.has(Number(q.id))) : [];

    if (examType && examType !== 'Toate') {
        filtered = filtered.filter(q => (q.exam_type || 'Diverse').includes(examType));
    }
    if (subject !== 'Toate') {
        filtered = filtered.filter(q => (q.category || '') === subject);
    }
    if (subcat !== 'Toate') {
        filtered = filtered.filter(q => (q.subcategory || '') === subcat);
    }
    if (diff !== 'Toate' && diff !== '') {
        filtered = filtered.filter(q => (q.difficulty || 'medium') === diff);
    }

    if (searchTerm) {
        filtered = filtered.filter(q =>
            (q.text || '').toLowerCase().includes(searchTerm) ||
            (q.code || '').toLowerCase().includes(searchTerm) ||
            (q.category || '').toLowerCase().includes(searchTerm) ||
            (q.subcategory || '').toLowerCase().includes(searchTerm) ||
            String(q.id).includes(searchTerm)
        );
    }

    list.innerHTML = '';

    if (filtered.length === 0) {
        list.innerHTML = '<p style="color:var(--text-secondary); text-align:center; padding: 30px;">Nu există alte întrebări disponibile pentru înlocuire conform filtrelor.</p>';
        return;
    }

    const toRender = filtered.slice(0, manualReplaceRenderLimit);

    toRender.forEach(q => {
        const card = document.createElement('div');
        card.className = 'detail-card';
        card.style.display = 'flex';
        card.style.gap = '14px';
        card.style.alignItems = 'flex-start';
        card.style.padding = '16px';
        card.style.border = '1px solid var(--border-color, rgba(255,255,255,0.08))';
        card.style.borderRadius = '8px';
        card.style.background = 'var(--bg-card, rgba(255,255,255,0.02))';
        card.style.overflow = 'hidden';
        card.style.flexShrink = '0';
        card.style.width = '100%';
        card.style.boxSizing = 'border-box';

        const R = window.AcaDeRenderer;
        const formattedCode = formatCodeText(q.code);

        let optsHtml = '';
        try {
            let opts = q.options;
            if (!opts && q.options_json) {
                opts = typeof q.options_json === 'string' ? JSON.parse(q.options_json) : q.options_json;
            }
            if (opts && Array.isArray(opts)) {
                const optCodeModes = (R && R.resolveOptionsCodeModes) ? R.resolveOptionsCodeModes(opts, q.type) : [];
                optsHtml = opts.map((opt, i) => {
                    const isCorrect = i === q.correct_index;
                    const isCodeOpt = optCodeModes.length > i ? optCodeModes[i] : (R ? R.isCodeOption(opt, q.type) : false);
                    const optInner = R ? R.renderOptionHtml(opt, q.type, q.subcategory, isCodeOpt) : escapeHtml(opt);
                    return `<div class="detail-opt ${isCorrect ? 'opt-correct' : ''} ${isCodeOpt ? 'code-option' : ''}" style="margin-bottom:4px;"><span><strong>${String.fromCharCode(65 + i)}.</strong> ${optInner}</span>${isCorrect ? '<span class="detail-opt-tag tag-correct">Corect</span>' : ''}</div>`;
                }).join('');
                optsHtml = `<div style="margin-top:8px;">${optsHtml}</div>`;
            }
        } catch (e) { }

        const diffBadgeClass = q.difficulty === 'easy' ? 'badge-easy' : (q.difficulty === 'hard' ? 'badge-hard' : 'badge-medium');
        const diffLabel = q.difficulty === 'easy' ? 'Ușoară' : (q.difficulty === 'hard' ? 'Grea' : 'Medie');

        card.innerHTML = `
            <div style="flex: 1; min-width: 0;">
                <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                    <span class="badge ${diffBadgeClass}">${diffLabel}</span>
                    <span class="badge" style="background:rgba(255,255,255,0.1);">${q.exam_type || 'Diverse'}</span>
                    <span class="badge" style="background:rgba(124,106,255,0.15); color:var(--accent-purple);">${q.category || ''}</span>
                    ${q.subcategory ? `<span class="badge" style="background:rgba(255,255,255,0.05); font-size:11px;">${q.subcategory}</span>` : ''}
                    <span style="font-size: 11px; color: var(--text-secondary); margin-left: auto;">ID: #${q.id}</span>
                </div>
                <div class="q-text" style="margin-top:8px; font-weight:500; white-space:pre-wrap; word-break:break-word;">${R ? R.renderRichTextHtml(q.text) : escapeHtml(formatQuestionText(q.text))}</div>
                ${formattedCode ? `<div class="detail-code" style="background:#0c0d1e; padding:10px; border-radius:4px; font-size:12px; color:#a6accd; margin:8px 0; max-width:100%; overflow-x:auto;">${R ? R.renderCodeBlockHtml(formattedCode, { subcategory: q.subcategory }) : `<pre style="margin:0; font-family: monospace; white-space: pre-wrap; word-break: break-word;">${escapeHtml(formattedCode)}</pre>`}</div>` : ''}
                ${(() => {
                const qImgs = parseImageUrls(q.image_url);
                return qImgs.length > 0 ? `
                        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; margin:10px auto; text-align:center; width:100%;">
                            ${qImgs.map(u => `<img src="${escapeHtml(u)}" style="max-height:180px; border-radius:8px; max-width:100%; display:block; margin:0 auto; box-shadow:0 4px 10px rgba(0,0,0,0.3); cursor:zoom-in;" onclick="openAdminLightbox(this.src)" title="Click pentru mărire">`).join('')}
                        </div>` : '';
            })()}
                ${optsHtml}
            </div>
            <div style="flex-shrink: 0;">
                <button class="btn btn-primary" style="padding: 8px 16px; white-space:nowrap;" onclick="confirmManualReplace(${q.id})">Alege Întrebarea</button>
            </div>
        `;
        list.appendChild(card);
    });

    if (filtered.length > manualReplaceRenderLimit) {
        const remaining = filtered.length - manualReplaceRenderLimit;
        const loadMoreDiv = document.createElement('div');
        loadMoreDiv.style.textAlign = 'center';
        loadMoreDiv.style.padding = '18px 10px';
        loadMoreDiv.innerHTML = `
            <button type="button" class="btn btn-secondary" onclick="loadMoreManualReplaceQuestions()" style="padding: 9px 20px; font-size: 13px; font-weight: 600; border-color: rgba(124,106,255,0.4); background: rgba(124,106,255,0.15); color: #fff;">
                ⬇️ Încarcă încă 60 de întrebări (rămase: ${remaining})
            </button>
            <div style="font-size: 11px; color: var(--text-muted); margin-top: 6px;">Se afișează ${manualReplaceRenderLimit} din ${filtered.length} întrebări filtrate</div>
        `;
        list.appendChild(loadMoreDiv);
    }

    if (window.AcaDeRenderer) window.AcaDeRenderer.enhanceContainer(list);
    else renderMath(list);
}
window.renderManualReplaceList = renderManualReplaceList;

window.confirmManualReplace = function (newQuestionId) {
    if (isReplacingForPreset) {
        const arr = Array.from(presetSelectedQuestions).map(n => Number(n));
        const idx = arr.findIndex(id => id === Number(replacingQuestionId));
        if (idx !== -1) {
            arr[idx] = Number(newQuestionId);
            presetSelectedQuestions = new Set(arr);
        } else {
            presetSelectedQuestions.add(Number(newQuestionId));
        }
        isReplacingForPreset = false;
        closeManualReplaceModal();
        renderPresetSelectedPreview();
        showToast('Întrebarea a fost înlocuită!');
        return;
    }

    if (currentDraftTest && currentDraftTest.questions_ids) {
        const idx = currentDraftTest.questions_ids.findIndex(id => String(id) === String(replacingQuestionId));
        if (idx !== -1) {
            currentDraftTest.questions_ids[idx] = newQuestionId;
        }
    }
    closeManualReplaceModal();
    previewAssignedTest(replacingDraftId, currentDraftTest);
};

window.reassignTest = async function (id) {
    const testToReassign = assignedTestsData.find(t => t.id === id);
    const studentName = testToReassign ? testToReassign.student_username : 'elevului';
    if (!confirm(`Sigur dorești să ștergi răspunsurile și să reasignezi acest test pentru ${studentName}?\n\nToate răspunsurile salvate vor fi șterse (progresul revine la 0%), iar termenul va fi prelungit cu cel puțin 24 de ore (până la următoarea oră fixă).`)) return;

    try {
        const res = await fetchWithToken(API_ASSIGNED_TESTS + '?id=' + id + '&action=reassign', { method: 'DELETE' });
        if (res.ok) {
            showToast('Testul a fost resetat și reasignat cu succes!');
            const asRes = await fetchWithToken(API_ASSIGNED_TESTS);
            if (asRes.ok) assignedTestsData = await asRes.json();
            await loadResults();
            if (testToReassign) {
                openSituatieDetail(testToReassign.student_username);
            }
        } else {
            const errData = await res.json().catch(() => ({}));
            showToast(errData.error || 'Eroare la reasignarea testului.', true);
        }
    } catch (e) {
        showToast('Eroare de rețea.', true);
    }
};

window.deleteAssignedTest = async function (id) {
    const testToDelete = assignedTestsData.find(t => t.id === id);
    const studentName = testToDelete ? testToDelete.student_username : 'elevului';
    if (!confirm(`Sigur ștergi DEFINITIV acest test asignat pentru ${studentName}?\n\nAceastă acțiune va șterge ireversibil tema și toate răspunsurile asociate din baza de date.`)) return;

    try {
        const res = await fetchWithToken(API_ASSIGNED_TESTS + '?id=' + id + '&action=delete', { method: 'DELETE' });
        if (res.ok) {
            showToast('Test șters definitiv din baza de date!');
            assignedTestsData = assignedTestsData.filter(t => t.id !== id);
            await loadResults();
            if (testToDelete) {
                openSituatieDetail(testToDelete.student_username);
            }
        } else {
            const errData = await res.json().catch(() => ({}));
            showToast(errData.error || 'Eroare la ștergerea testului.', true);
        }
    } catch (e) {
        showToast('Eroare de rețea.', true);
    }
};

window.deleteResultHistory = async function (id, username) {
    if (!confirm("Sigur ștergi acest rezultat din istoric? Această acțiune este ireversibilă.")) return;
    try {
        const res = await fetchWithToken(API_DEL_RESULT + '?id=' + id, { method: 'DELETE' });
        if (res.ok) {
            showToast('Rezultat șters cu succes!');
            // Reload data
            await loadResults();
            openSituatieDetail(username);
        } else {
            showToast('Eroare la ștergerea rezultatului', true);
        }
    } catch (e) {
        showToast('Eroare de rețea', true);
    }
};

window.toggleResultDiscussed = async function (id, username) {
    const resItem = (resultsData || []).find(x => x.id == id);
    if (!resItem) return;

    const currentlyDiscussed = (resItem.is_discussed === true || resItem.student_email === 'discussed' || resItem.student_email === 'discutat');
    const newDiscussed = !currentlyDiscussed;

    // Optimistic UI update - instant visual feedback without blocking dialogs
    resItem.is_discussed = newDiscussed;
    resItem.student_email = newDiscussed ? 'discussed' : null;
    if (typeof openSituatieDetail === 'function') {
        openSituatieDetail(username);
    }

    try {
        const res = await fetchWithToken('/.netlify/functions/update-result-status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, discussed: newDiscussed })
        });
        if (!res.ok) {
            // Revert on failure
            resItem.is_discussed = currentlyDiscussed;
            resItem.student_email = currentlyDiscussed ? 'discussed' : null;
            if (typeof openSituatieDetail === 'function') openSituatieDetail(username);
            showToast('Eroare la actualizarea statusului testului.', true);
        }
    } catch (e) {
        // Revert on failure
        resItem.is_discussed = currentlyDiscussed;
            resItem.student_email = currentlyDiscussed ? 'discussed' : null;
        if (typeof openSituatieDetail === 'function') openSituatieDetail(username);
        showToast('Eroare de conexiune la server.', true);
    }
};

async function regenerateQuestion(testId, oldQuestionId) {
    try {
        showToast('Se caută o altă întrebare...', false);

        let res;
        if (testId === 'draft') {
            res = await fetchWithToken(API_ASSIGNED_TESTS, {
                method: 'PUT',
                body: JSON.stringify({
                    action: 'regenerate_draft',
                    student_username: currentDraftTest.student_username,
                    exam_type: currentDraftTest.exam_type,
                    current_questions_ids: currentDraftTest.questions_ids,
                    old_question_id: oldQuestionId
                })
            });
        } else {
            res = await fetchWithToken(API_ASSIGNED_TESTS, {
                method: 'PUT',
                body: JSON.stringify({
                    action: 'regenerate',
                    id: testId,
                    old_question_id: oldQuestionId
                })
            });
        }

        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || 'Eroare necunoscută');
        }

        const data = await res.json();

        if (testId === 'draft') {
            const newQId = data.new_question_id;
            currentDraftTest.questions_ids = currentDraftTest.questions_ids.map(qid => String(qid) === String(oldQuestionId) ? newQId : qid);
            const testQs = currentDraftTest.questions_ids.map(qid => questionsData.find(q => String(q.id) === String(qid))).filter(Boolean);
            renderPreviewTest(testQs);
            showToast('Întrebarea a fost înlocuită!');
        } else {
            const updatedTest = data;
            const idx = assignedTestsData.findIndex(t => String(t.id) === String(testId));
            if (idx !== -1) assignedTestsData[idx] = updatedTest;

            const testQs = (updatedTest.questions_ids || []).map(qid => questionsData.find(q => String(q.id) === String(qid))).filter(Boolean);
            renderPreviewTest(testQs);

            showToast('Întrebarea a fost înlocuită!');
            loadSituatie();
        }
    } catch (err) {
        showToast('Eroare: ' + err.message, true);
    }
}

function closePreviewModal() {
    document.getElementById('modal-preview-test').style.display = 'none';
    currentlyPreviewedTestId = null;
}

