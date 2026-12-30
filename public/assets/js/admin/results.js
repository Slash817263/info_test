/* ==================== REZULTATE ==================== */
async function loadResults() {
    try {
        const res = await fetchWithToken(`${API_RESULTS}?summary=true`);
        if (!res.ok) throw new Error();
        resultsData = await res.json();
    } catch (e) {
        console.error('Error loading results:', e);
    }
}

function getAdminTestInfo(r) {
    const rawType = (r.test_type || 'initial').toLowerCase().trim();
    const isAssigned = r.assigned_test_id || rawType === 'tema' || rawType.startsWith('tema');
    const isInitial = !isAssigned && (rawType === 'initial' || rawType.startsWith('initial') || !r.test_type);

    let examCategory = r.exam_type || '';
    if (!examCategory && (rawType.includes(':') || (rawType.includes('_') && !rawType.startsWith('progress_')))) {
        examCategory = rawType.split(/[:_]/)[1];
    }

    if (!examCategory && Array.isArray(r.details_json) && r.details_json.length > 0) {
        const firstWithExam = r.details_json.find(d => d && d.exam_type);
        if (firstWithExam) {
            examCategory = firstWithExam.exam_type;
        } else {
            const has6Opts = r.details_json.some(d => d && Array.isArray(d.options) && d.options.length > 4);
            if (has6Opts) {
                examCategory = 'Poli';
            } else if (r.details_json.length === 9) {
                examCategory = 'Academie';
            } else if (r.details_json.length === 50) {
                examCategory = 'Inițial';
            } else {
                examCategory = 'Diverse';
            }
        }
    }

    if (isInitial) {
        return {
            title: 'Test Inițial',
            label: '📋 Inițial',
            badge: '<span class="badge badge-easy">Inițial</span>'
        };
    }
    if (isAssigned) {
        const cat = examCategory && examCategory !== 'Initial' ? examCategory : 'BAC';
        return {
            title: `Temă (${cat})`,
            label: `📚 TEMĂ (${cat})`,
            badge: `<span class="badge" style="background:rgba(124,106,255,0.2); color:#c4b5fd; border:1px solid rgba(124,106,255,0.4);">TEMĂ (${cat})</span>`
        };
    }
    if (examCategory === 'Zilnic' || rawType.includes('zilnic')) {
        return {
            title: 'Test Zilnic Adaptiv',
            label: '🎯 Zilnic',
            badge: '<span class="badge" style="background:rgba(56,189,248,0.2); color:#38bdf8; border:1px solid rgba(56,189,248,0.4);">🎯 Zilnic</span>'
        };
    }
    const cat = examCategory || 'Diverse';
    return {
        title: `Test Intermediar (${cat})`,
        label: `🎯 Intermediar (${cat})`,
        badge: `<span class="badge badge-medium">Intermediar (${cat})</span>`
    };
}



/* ==================== MODAL DETALII REZULTAT ==================== */

async function openDetailsModal(resultId, defaultFilter = 'all') {
    let r = resultsData.find(x => x.id == resultId);
    if (!r && Array.isArray(window.lastLoadedResults)) {
        r = window.lastLoadedResults.find(x => x.id == resultId);
    }
    if (!r) {
        showToast('Eroare: Rezultatul nu a fost găsit în datele încărcate.', true);
        return;
    }

    if (!r.details_json) {
        try {
            const res = await fetchWithToken(`${API_RESULTS}?id=${resultId}`);
            if (res.ok) {
                const fullR = await res.json();
                if (fullR && fullR.details_json) {
                    r.details_json = fullR.details_json;
                    r.answers_json = fullR.answers_json;
                }
            }
        } catch (e) {
            console.error("Failed to load result details", e);
        }
    }

    currentSelectedResult = r;
    currentDetailsFilter = defaultFilter;

    let details = r.details_json;
    if (typeof details === 'string') {
        try { details = JSON.parse(details); } catch (e) { details = []; }
    }
    if (!Array.isArray(details)) {
        if (details && typeof details === 'object') {
            details = Object.values(details);
        } else {
            details = [];
        }
    }

    const totalQs = details.length;
    const correctQs = details.filter(d => d && (d.isCorrect === true || d.is_correct === true || d.correct === true || (d.studentAnswer !== null && d.studentAnswer !== undefined && d.studentAnswer === d.correctAnswer))).length;
    const wrongQs = totalQs - correctQs;
    const flaggedQs = details.filter(d => d && (d.flagged === true || d.isFlagged === true)).length;

    const pct = Math.round((r.score / r.total_points) * 100) || 0;
    const testInfo = getAdminTestInfo(r);
    const testTitle = testInfo.title || 'Test';
    const isAft9 = /academie/i.test(testTitle) && (
        totalQs === 9 ||
        (Number(r.total_points) === 100 && Number(r.score) >= 10 && Number(r.score) <= 100 && Number(r.score) % 10 === 0)
    );
    const aftGrade = isAft9 ? (totalQs === 9 ? Math.min(10, correctQs + 1) : Math.round(Number(r.score) / 10)) : null;
    const aftMeta = aftGrade !== null ? ` • Nota AFT: ${aftGrade},00/10 (1p oficiu)` : '';
    const flaggedMeta = flaggedQs > 0 ? ` • 🚩 ${flaggedQs} ${flaggedQs === 1 ? 'marcată' : 'marcate'}` : '';
    document.getElementById('details-student-name').textContent = `Rezultat: ${r.student_name || r.student_username || 'Anonim'}`;
    document.getElementById('details-student-meta').textContent = `${testTitle} • Scor: ${r.score || 0}/${r.total_points || 0} (${pct}%)${aftMeta}${flaggedMeta} • Timp: ${formatTime(r.time_taken_ms || 0)} • ${r.blur_count || 0} pierderi focus`;

    document.getElementById('count-all').textContent = totalQs;
    document.getElementById('count-wrong').textContent = wrongQs;
    document.getElementById('count-correct').textContent = correctQs;
    const filterBtnFlagged = document.getElementById('filter-btn-flagged');
    const countFlaggedEl = document.getElementById('count-flagged');
    if (filterBtnFlagged) filterBtnFlagged.style.display = '';
    if (countFlaggedEl) countFlaggedEl.textContent = flaggedQs;

    // Reset filter buttons UI
    document.querySelectorAll('.details-filter-btn').forEach(btn => btn.classList.remove('active'));
    const defaultFilterBtn = document.getElementById('filter-btn-' + defaultFilter);
    if (defaultFilterBtn) defaultFilterBtn.classList.add('active');

    renderDetailsList(details, defaultFilter);
    document.getElementById('modal-details').style.display = 'flex';
}

window.viewResultDetails = openDetailsModal;

function closeDetailsModal() {
    document.getElementById('modal-details').style.display = 'none';
}

function setDetailsFilter(filterType, btn) {
    currentDetailsFilter = filterType;
    document.querySelectorAll('.details-filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    if (!currentSelectedResult) return;
    let details = currentSelectedResult.details_json;
    if (typeof details === 'string') {
        try { details = JSON.parse(details); } catch (e) { }
    }
    if (!Array.isArray(details)) details = [];
    renderDetailsList(details, filterType);
}

function renderDetailsList(details, filter) {
    const container = document.getElementById('details-list');
    if (!details || details.length === 0) {
        container.innerHTML = `<div style="text-align:center; padding:30px; color:var(--text-secondary);">Nu există detalii stocate pentru acest test (răspunsurile individuale nu au fost salvate).</div>`;
        return;
    }

    const filtered = details.filter(d => {
        if (!d) return false;
        const isOk = d.isCorrect === true || d.is_correct === true || d.correct === true || (d.studentAnswer !== null && d.studentAnswer !== undefined && d.studentAnswer === d.correctAnswer);
        const isFlagged = d.flagged === true || d.isFlagged === true;
        if (filter === 'wrong') return !isOk;
        if (filter === 'correct') return isOk;
        if (filter === 'flagged') return isFlagged;
        return true;
    });

    if (filtered.length === 0) {
        const emptyMsg = filter === 'flagged'
            ? 'Elevul nu a marcat cu steguleț nicio întrebare la acest test.'
            : 'Nicio întrebare găsită pentru filtrul selectat.';
        container.innerHTML = `<div style="text-align:center; padding:30px; color:var(--text-secondary);">${emptyMsg}</div>`;
        return;
    }

    const R = window.AcaDeRenderer;
    const html = filtered.map((item, idx) => {
        if (!item) return '';
        const isOk = item.isCorrect === true || item.is_correct === true || item.correct === true || (item.studentAnswer !== null && item.studentAnswer !== undefined && item.studentAnswer === item.correctAnswer);
        const isFlagged = item.flagged === true || item.isFlagged === true;
        const statusBadge = isOk
            ? `<span class="score-badge score-excellent">✔️ Corect</span>`
            : `<span class="score-badge score-low">❌ Greșit</span>`;

        const diffMap = { easy: 'Ușoară', medium: 'Medie', hard: 'Grea' };
        const diffLabel = diffMap[item.difficulty] || item.difficulty || 'Normal';

        const itemOpts = item.options || [];
        const optCodeModes = (R && R.resolveOptionsCodeModes) ? R.resolveOptionsCodeModes(itemOpts, item.type) : [];
        const optsHtml = itemOpts.map((optText, optIdx) => {
            const isStudentChoice = item.studentAnswer === optIdx;
            const isCorrectChoice = item.correctAnswer === optIdx;

            let optClass = '';
            let tagHtml = '';

            if (isCorrectChoice) {
                optClass = 'opt-correct';
                tagHtml = `<span class="detail-opt-tag tag-correct">Răspuns Corect</span>`;
            } else if (isStudentChoice && !isOk) {
                optClass = 'opt-wrong';
                tagHtml = `<span class="detail-opt-tag tag-wrong">Ales de student (Incorect)</span>`;
            }

            const optLetter = String.fromCharCode(65 + optIdx); // A, B, C, D
            const isCodeOpt = optCodeModes.length > optIdx ? optCodeModes[optIdx] : (R ? R.isCodeOption(optText, item.type) : false);
            const optInner = R ? R.renderOptionHtml(optText, item.type, item.subcategory, isCodeOpt) : escapeHtml(optText);
            return `
                        <div class="detail-opt ${optClass} ${isCodeOpt ? 'code-option' : ''}">
                            <span><strong>${optLetter}.</strong> ${optInner}</span>
                            ${tagHtml}
                        </div>
                    `;
        }).join('');

        const formattedCode = formatCodeText(item.code);
        const codeHtml = formattedCode
            ? `<div class="detail-code" style="background:#0c0d1e; padding:10px; border-radius:6px; font-size:13px; color:#a6accd; margin:8px 0; max-width:100%; overflow-x:auto;">${R ? R.renderCodeBlockHtml(formattedCode, { subcategory: item.subcategory }) : `<pre style="margin:0; font-family: monospace; white-space: pre-wrap; word-break: break-word;">${escapeHtml(formattedCode)}</pre>`}</div>`
            : '';
        const itemImgs = parseImageUrls(item.image_url);
        const imageHtml = itemImgs.length > 0 ? `
            <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; margin:12px auto; text-align:center; width:100%;">
                ${itemImgs.map(u => `<img src="${escapeHtml(u)}" style="max-height:220px; max-width:100%; border-radius:8px; border:1px solid rgba(255,255,255,0.1); margin:0 auto; display:block; box-shadow:0 4px 12px rgba(0,0,0,0.3); cursor:zoom-in;" onclick="openAdminLightbox(this.src)" title="Click pentru mărire">`).join('')}
            </div>` : '';
        const rawHint = item.hint || item.explanation;
        const hintHtml = rawHint ? `<div style="margin-top:8px; font-size:12px; color:var(--text-secondary); background:rgba(255,255,255,0.03); padding:6px 10px; border-radius:6px; border-left:3px solid var(--accent-purple);">💡 <em>${R ? R.renderRichTextHtml(rawHint) : escapeHtml(rawHint)}</em></div>` : '';
        const textHtml = R ? R.renderRichTextHtml(item.text) : escapeHtml(formatQuestionText(item.text));

        return `
                    <div class="detail-card ${isOk ? 'correct' : 'wrong'}${isFlagged ? ' is-flagged' : ''}" style="overflow: hidden;">
                        <div class="detail-header">
                            <div>
                                <span style="font-weight:700; color:var(--accent-purple); font-size:13px;">#${item.number || (idx + 1)}</span>
                                <span class="badge" style="background:rgba(255,255,255,0.05); color:var(--text-secondary); margin-left:6px;">Dificultate: ${diffLabel}</span>
                                ${isFlagged ? `<span class="badge badge-flagged" style="margin-left:6px;">🚩 Marcată de elev</span>` : ''}
                            </div>
                            <div>${statusBadge}</div>
                        </div>
                        <div style="font-size:15px; font-weight:600; color:var(--text-primary); margin-bottom:8px; white-space:pre-wrap; word-break:break-word;">${textHtml}</div>
                        ${codeHtml}
                        ${imageHtml}
                        <div style="margin-top:12px;">${optsHtml}</div>
                        ${hintHtml}
                    </div>
                `;
    }).join('');

    container.innerHTML = html;
    if (R) {
        R.enhanceContainer(container);
    } else {
        renderMath(container);
    }
}

