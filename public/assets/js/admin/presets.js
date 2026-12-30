/* ==================== PRESET TESTS (TESTE PREDEFINITE) ==================== */
// Note: presetTestsData and presetSelectedQuestions are initialized at module state level

// Date time helpers for bulk assign
function initBulkAssignDateTime() {
    initDateTimeSelects('bulk-assign');
    setBulkAssignQuickDate(3, 20); // Default 3 days ahead, 20:00
}

function setBulkAssignQuickDate(daysFromNow, hour = 20) {
    const d = new Date();
    d.setDate(d.getDate() + daysFromNow);
    d.setHours(hour, 0, 0, 0);
    setDateTimeSelects('bulk-assign', d);
    updateBulkAssignDeadlinePreview();
}

function updateBulkAssignDeadlinePreview() {
    const iso = getDateTimeFromSelects('bulk-assign');
    const preview = document.getElementById('bulk-assign-deadline-preview');
    if (!preview) return;
    if (iso) {
        preview.textContent = `📅 Termen: ${formatEuropeanDateTime(iso)} (Format 24h)`;
    } else {
        preview.textContent = '📅 Termen: Selectează data și ora';
    }
}

async function loadPresetTests(force = false) {
    const grid = document.getElementById('presets-grid');
    const loading = document.getElementById('loading-presets');
    const empty = document.getElementById('empty-presets');
    const badge = document.getElementById('badge-presets-count');

    if (loading) loading.style.display = 'block';
    if (empty) empty.style.display = 'none';

    try {
        const res = await fetchWithToken(API_PRESET_TESTS);
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || 'Eroare la încărcarea testelor predefinite');
        }

        const json = await res.json();
        if (json && json.table_missing) {
            presetTestsData = [];
            if (badge) badge.textContent = '0';
            if (grid) {
                grid.innerHTML = `
                    <div style="grid-column: 1 / -1; background: rgba(124, 106, 255, 0.08); border: 1px dashed rgba(124, 106, 255, 0.35); border-radius: 12px; padding: 32px 24px; text-align: center;">
                        <div style="font-size: 38px; margin-bottom: 12px;">⚡</div>
                        <h3 style="font-size: 17px; font-weight: 700; margin: 0 0 8px 0; color: #fff;">Activează Funcționalitatea de Teste Predefinite</h3>
                        <p style="font-size: 13px; color: var(--text-secondary); max-width: 520px; margin: 0 auto 16px auto; line-height: 1.6;">
                            Tabela pentru teste predefinite este pregătită! Tot ce trebuie să faci este să rulezi scriptul <strong style="color: #c4b5fd;">supabase_preset_tests_migration.sql</strong> în Supabase SQL Editor.
                        </p>
                    </div>
                `;
            }
            return;
        }

        presetTestsData = Array.isArray(json) ? json : (json.presets || []);
        if (badge) badge.textContent = presetTestsData.length;
        renderPresetTestsGrid();
    } catch (e) {
        console.error('Error loading preset tests:', e);
        if (grid) {
            grid.innerHTML = `
                <div style="grid-column: 1 / -1; background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.3); border-radius: 12px; padding: 24px; text-align: center; color: #f87171;">
                    <div style="font-size: 32px; margin-bottom: 8px;">⚠️</div>
                    <h3 style="font-size: 16px; font-weight: 700; margin: 0 0 8px 0; color: #fff;">Tabela Teste Predefinite nu este creată încă</h3>
                    <p style="font-size: 13px; max-width: 500px; margin: 0 auto 14px auto; line-height: 1.5;">${escapeHtml(e.message)}</p>
                    <p style="font-size: 12px; color: var(--text-secondary); margin: 0;">Pentru a activa această funcționalitate, rulează scriptul <code>supabase_preset_tests_migration.sql</code> în Supabase SQL Editor.</p>
                </div>
            `;
        }
    } finally {
        if (loading) loading.style.display = 'none';
    }
}

function renderPresetTestsGrid() {
    const grid = document.getElementById('presets-grid');
    const empty = document.getElementById('empty-presets');
    if (!grid) return;

    const searchTerm = (document.getElementById('search-presets')?.value || '').toLowerCase().trim();
    const catFilter = document.getElementById('filter-presets-cat')?.value || '';

    let filtered = (presetTestsData || []).filter(pt => {
        if (catFilter && pt.exam_type !== catFilter) return false;
        if (searchTerm) {
            const titleMatch = (pt.title || '').toLowerCase().includes(searchTerm);
            const descMatch = (pt.description || '').toLowerCase().includes(searchTerm);
            const catMatch = (pt.exam_type || '').toLowerCase().includes(searchTerm);
            if (!titleMatch && !descMatch && !catMatch) return false;
        }
        return true;
    });

    if (filtered.length === 0) {
        grid.innerHTML = '';
        if (empty) empty.style.display = (presetTestsData || []).length === 0 ? 'block' : 'none';
        if ((presetTestsData || []).length > 0) {
            grid.innerHTML = '<div style="grid-column: 1 / -1; text-align: center; padding: 40px; color: var(--text-secondary); font-size: 14px;">Nu a fost găsit niciun test predefinit conform căutării.</div>';
        }
        return;
    }

    if (empty) empty.style.display = 'none';

    grid.innerHTML = filtered.map(pt => {
        const qCount = Array.isArray(pt.questions_ids) ? pt.questions_ids.length : 0;
        const timeVal = pt.time_limit_minutes || pt.time_limit_min || 0;
        const timeStr = timeVal > 0 ? `${timeVal} min` : 'Nelimitat';
        const activeAssigned = pt.active_assigned ?? pt.stats?.pending ?? 0;
        const completedAssigned = pt.completed_assigned ?? pt.stats?.completed ?? 0;
        const totalAssigned = pt.total_assigned ?? pt.stats?.total ?? (activeAssigned + completedAssigned);

        const examBadges = {
            'BAC': '<span class="badge" style="background: rgba(124, 106, 255, 0.2); color: #c4b5fd; border: 1px solid rgba(124, 106, 255, 0.4);">🎓 BAC</span>',
            'Poli': '<span class="badge" style="background: rgba(56, 189, 248, 0.2); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.4);">🏛️ Poli</span>',
            'Academie': '<span class="badge" style="background: rgba(251, 191, 36, 0.2); color: #fde68a; border: 1px solid rgba(251, 191, 36, 0.4);">📝 Academie</span>',
            'Diverse': '<span class="badge" style="background: rgba(168, 85, 247, 0.2); color: #e9d5ff; border: 1px solid rgba(168, 85, 247, 0.4);">🧠 Diverse</span>',
            'Toate': '<span class="badge" style="background: rgba(45, 212, 191, 0.2); color: #99f6e4; border: 1px solid rgba(45, 212, 191, 0.4);">🌐 Toate</span>'
        };
        const examBadge = examBadges[pt.exam_type] || `<span class="badge">${escapeHtml(pt.exam_type || '')}</span>`;

        return `
            <div class="preset-card">
                <div class="preset-card-header">
                    <div style="flex: 1; min-width: 0;">
                        <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px; flex-wrap: wrap;">
                            ${examBadge}
                            <span class="badge" style="background: rgba(255, 255, 255, 0.06); color: var(--text-secondary); font-size: 11px;">
                                ⏱️ ${timeStr}
                            </span>
                            <span class="badge" style="background: rgba(124, 106, 255, 0.15); color: var(--accent-purple); font-weight: 700; font-size: 11px;">
                                ❓ ${qCount} întrebări
                            </span>
                        </div>
                        <h3 class="preset-card-title">${escapeHtml(pt.title || 'Fără titlu')}</h3>
                    </div>
                </div>

                ${pt.description ? `<p class="preset-card-desc">${escapeHtml(pt.description)}</p>` : '<div style="height: 6px;"></div>'}

                <div class="preset-card-stats">
                    <div class="preset-stat-pill" title="Teme în curs de rezolvare de către elevi">
                        <span class="preset-stat-num" style="color: #fbbf24;">${activeAssigned}</span>
                        <span class="preset-stat-label">În Așteptare</span>
                    </div>
                    <div class="preset-stat-pill" title="Teme completate și predate de elevi">
                        <span class="preset-stat-num" style="color: #34d399;">${completedAssigned}</span>
                        <span class="preset-stat-label">Completate</span>
                    </div>
                    <div class="preset-stat-pill" title="Total asignări până în prezent">
                        <span class="preset-stat-num" style="color: #c4b5fd;">${totalAssigned}</span>
                        <span class="preset-stat-label">Total Asignări</span>
                    </div>
                </div>

                <div class="preset-card-actions">
                    <button class="btn btn-primary" onclick="openBulkAssignModal('${pt.id}')" style="flex: 1; justify-content: center; padding: 9px 14px; font-weight: 700; font-size: 13px; display: inline-flex; align-items: center; gap: 6px; box-shadow: 0 4px 15px rgba(124, 106, 255, 0.3);">
                        <span>🚀</span> Asignează Elevilor
                    </button>
                    <button class="btn btn-secondary" onclick="openEditPresetModal('${pt.id}')" title="Modifică testul sau întrebările" style="padding: 9px 12px; font-size: 13px;">
                        ✏️
                    </button>
                    <button class="btn btn-secondary" onclick="deletePresetTest('${pt.id}', '${escapeHtml(pt.title || '')}')" title="Șterge testul predefinit" style="padding: 9px 12px; font-size: 13px; color: var(--accent-red); border-color: rgba(239,68,68,0.3);">
                        🗑️
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

function openCreatePresetModal() {
    const modal = document.getElementById('modal-preset-test');
    if (!modal) return;
    document.getElementById('preset-id').value = '';
    document.getElementById('modal-preset-heading').innerHTML = '<span class="gradient-text">Creează Test Predefinit</span>';
    document.getElementById('preset-title').value = '';
    document.getElementById('preset-category').value = 'BAC';
    document.getElementById('preset-time-limit').value = 0;
    document.getElementById('preset-description').value = '';
    
    const targetInput = document.getElementById('preset-target-count');
    if (targetInput) targetInput.value = 10;

    presetSelectedQuestions = new Set();
    renderPresetSelectedPreview();
    modal.style.display = 'flex';
}

function openEditPresetModal(id) {
    const preset = (presetTestsData || []).find(p => String(p.id) === String(id));
    if (!preset) return;

    const modal = document.getElementById('modal-preset-test');
    if (!modal) return;

    document.getElementById('preset-id').value = preset.id;
    document.getElementById('modal-preset-heading').innerHTML = '<span class="gradient-text">Modifică Test Predefinit</span>';
    document.getElementById('preset-title').value = preset.title || '';
    document.getElementById('preset-category').value = preset.exam_type || 'BAC';
    document.getElementById('preset-time-limit').value = preset.time_limit_minutes || preset.time_limit_min || 0;
    document.getElementById('preset-description').value = preset.description || '';

    const qIds = Array.isArray(preset.questions_ids) ? preset.questions_ids.map(n => Number(n)) : [];
    presetSelectedQuestions = new Set(qIds);

    const targetInput = document.getElementById('preset-target-count');
    if (targetInput) targetInput.value = Math.max(10, qIds.length);

    renderPresetSelectedPreview();
    modal.style.display = 'flex';
}

function closePresetModal() {
    const modal = document.getElementById('modal-preset-test');
    if (modal) modal.style.display = 'none';
}
window.closePresetModal = closePresetModal;

async function openManualSelectForPreset() {
    isSelectingForPreset = true;
    manuallySelectedQuestions = new Set(Array.from(presetSelectedQuestions || []).map(n => Number(n)));

    const modal = document.getElementById('modal-manual-select');
    if (modal) {
        modal.style.zIndex = '1060';
        modal.style.display = 'flex';
    }

    const presetCat = document.getElementById('preset-category') ? document.getElementById('preset-category').value : 'Diverse';
    const modalCat = document.getElementById('manual-filter-cat');
    if (modalCat) modalCat.value = presetCat;

    const searchInput = document.getElementById('manual-search');
    if (searchInput) searchInput.value = '';
    const subjectSelect = document.getElementById('manual-filter-subject');
    if (subjectSelect) subjectSelect.value = 'Toate';
    const subcatSelect = document.getElementById('manual-filter-subcat');
    if (subcatSelect) {
        subcatSelect.style.display = 'none';
        subcatSelect.value = 'Toate';
    }
    const diffSelect = document.getElementById('manual-filter-diff');
    if (diffSelect) diffSelect.value = 'Toate';

    const statusSelect = document.getElementById('manual-filter-status');
    if (statusSelect) {
        statusSelect.style.display = 'none';
        statusSelect.value = 'Toate';
    }

    const countEl = document.getElementById('manual-selected-count');
    if (countEl) countEl.innerText = `${manuallySelectedQuestions.size} selectate`;

    const list = document.getElementById('manual-select-list');
    if (!questionsData || questionsData.length === 0) {
        if (list) {
            list.innerHTML = '<div style="text-align:center; padding: 40px;"><div class="spinner" style="margin: 0 auto 12px auto;"></div><p style="color:var(--text-secondary);">Se încarcă banca de întrebări...</p></div>';
        }
        try {
            await loadQuestions();
        } catch (e) {
            console.error('Eroare loadQuestions:', e);
            if (list) list.innerHTML = '<p style="color:var(--accent-red); text-align:center; padding: 30px;">Eroare la încărcarea întrebărilor. Te rugăm să reîncerci.</p>';
            return;
        }
    }
    renderManualSelectionList();
}
window.openManualSelectForPreset = openManualSelectForPreset;

function updatePresetAutoFillButton() {
    const targetInput = document.getElementById('preset-target-count');
    const btn = document.getElementById('btn-preset-auto-fill');
    const countLabel = document.getElementById('preset-questions-count-label');
    if (!targetInput) return;

    let targetCount = parseInt(targetInput.value);
    if (isNaN(targetCount) || targetCount < 1) {
        targetCount = 10;
    }

    const currentCount = presetSelectedQuestions ? presetSelectedQuestions.size : 0;
    const diff = targetCount - currentCount;

    if (countLabel) {
        countLabel.innerHTML = `<span style="color: #fff; font-weight: 800;">${currentCount}</span> din <span style="color: #38bdf8; font-weight: 800;">${targetCount}</span> întrebări ${currentCount === 1 ? 'selectată' : 'selectate'}`;
    }

    if (!btn) return;

    if (diff > 0) {
        btn.disabled = false;
        btn.style.opacity = '1';
        btn.style.cursor = 'pointer';
        btn.innerHTML = `<span>🎲</span> Completează restul de ${diff}`;
        btn.title = `Completează automat cu ${diff} întrebări aleatorii până la totalul de ${targetCount}`;
    } else if (diff === 0) {
        btn.disabled = true;
        btn.style.opacity = '0.6';
        btn.style.cursor = 'not-allowed';
        btn.innerHTML = `<span>✅</span> Țintă atinsă (${currentCount}/${targetCount})`;
        btn.title = `Ai selectat deja exact ${targetCount} întrebări`;
    } else {
        btn.disabled = true;
        btn.style.opacity = '0.6';
        btn.style.cursor = 'not-allowed';
        btn.innerHTML = `<span>⚠️</span> Peste țintă (${currentCount}/${targetCount})`;
        btn.title = `Ai selectat ${currentCount} întrebări (cu ${-diff} mai multe decât ținta de ${targetCount})`;
    }
}
window.updatePresetAutoFillButton = updatePresetAutoFillButton;

async function autoFillPresetRandomQuestions() {
    const targetInput = document.getElementById('preset-target-count');
    const targetCount = parseInt(targetInput?.value) || 10;
    
    if (targetCount <= 0) {
        showToast('Setează un număr țintă valid (minim 1)!', true);
        return;
    }

    const currentCount = presetSelectedQuestions.size;
    const needed = targetCount - currentCount;

    if (needed <= 0) {
        showToast(`Ai atins deja numărul țintă de întrebări (${currentCount}/${targetCount})!`);
        return;
    }

    if (!questionsData || questionsData.length === 0) {
        showToast('Se încarcă banca de întrebări...', false);
        try {
            await loadQuestions();
        } catch (e) {
            showToast('Eroare la încărcarea întrebărilor', true);
            return;
        }
    }

    const currentIds = new Set(Array.from(presetSelectedQuestions || []).map(n => Number(n)));
    const presetCat = document.getElementById('preset-category')?.value || 'BAC';

    let pool = questionsData.filter(q => 
        !currentIds.has(Number(q.id)) &&
        (presetCat === 'Toate' || (q.exam_type || 'Diverse').includes(presetCat))
    );

    if (pool.length < needed) {
        const fallback = questionsData.filter(q => !currentIds.has(Number(q.id)));
        pool = fallback;
    }

    if (pool.length === 0) {
        showToast('Nu mai există întrebări disponibile în baza de date!', true);
        return;
    }

    // Shuffle pool using Fisher-Yates
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    const toAdd = shuffled.slice(0, needed);
    toAdd.forEach(q => presetSelectedQuestions.add(Number(q.id)));

    renderPresetSelectedPreview();
    showToast(`S-au adăugat automat ${toAdd.length} întrebări aleatorii! Total: ${presetSelectedQuestions.size}/${targetCount}`);
}
window.autoFillPresetRandomQuestions = autoFillPresetRandomQuestions;

async function swapPresetQuestionRandom(oldQuestionId) {
    if (!questionsData || questionsData.length === 0) {
        showToast('Se încarcă banca de întrebări...', false);
        try {
            await loadQuestions();
        } catch (e) {
            showToast('Eroare la încărcarea întrebărilor', true);
            return;
        }
    }

    const currentIds = new Set(Array.from(presetSelectedQuestions || []).map(n => Number(n)));
    const oldQ = questionsData.find(q => Number(q.id) === Number(oldQuestionId));
    const presetCat = document.getElementById('preset-category')?.value || 'BAC';

    let candidates = [];
    if (oldQ) {
        if (presetCat !== 'Toate') {
            candidates = questionsData.filter(q => 
                !currentIds.has(Number(q.id)) &&
                (q.exam_type || 'Diverse').includes(presetCat) &&
                q.category === oldQ.category &&
                q.difficulty === oldQ.difficulty
            );
            if (candidates.length === 0) {
                candidates = questionsData.filter(q => 
                    !currentIds.has(Number(q.id)) &&
                    (q.exam_type || 'Diverse').includes(presetCat) &&
                    q.category === oldQ.category
                );
            }
        } else {
            candidates = questionsData.filter(q => 
                !currentIds.has(Number(q.id)) &&
                q.category === oldQ.category &&
                q.difficulty === oldQ.difficulty
            );
            if (candidates.length === 0) {
                candidates = questionsData.filter(q => 
                    !currentIds.has(Number(q.id)) &&
                    q.category === oldQ.category
                );
            }
        }
    }

    if (candidates.length === 0) {
        candidates = questionsData.filter(q => 
            !currentIds.has(Number(q.id)) &&
            (presetCat === 'Toate' || (q.exam_type || 'Diverse').includes(presetCat))
        );
    }

    if (candidates.length === 0) {
        candidates = questionsData.filter(q => !currentIds.has(Number(q.id)));
    }

    if (candidates.length === 0) {
        showToast('Nu există altă întrebare disponibilă pentru înlocuire!', true);
        return;
    }

    const randomIndex = Math.floor(Math.random() * candidates.length);
    const newQ = candidates[randomIndex];

    const arr = Array.from(presetSelectedQuestions).map(n => Number(n));
    const idx = arr.findIndex(id => id === Number(oldQuestionId));
    if (idx !== -1) {
        arr[idx] = Number(newQ.id);
        presetSelectedQuestions = new Set(arr);
    } else {
        presetSelectedQuestions.add(Number(newQ.id));
    }

    renderPresetSelectedPreview();
    showToast(`Întrebarea a fost schimbată aleator cu #${newQ.id}!`);
}
window.swapPresetQuestionRandom = swapPresetQuestionRandom;

async function openManualReplaceForPreset(oldQuestionId) {
    isReplacingForPreset = true;
    replacingDraftId = null;
    replacingQuestionId = Number(oldQuestionId);

    const modal = document.getElementById('modal-manual-replace');
    if (modal) {
        modal.style.zIndex = '1060';
        modal.style.display = 'flex';
    }
    const list = document.getElementById('manual-replace-list');

    const presetCat = document.getElementById('preset-category') ? document.getElementById('preset-category').value : 'Diverse';
    const modalCat = document.getElementById('manual-replace-filter-cat');
    if (modalCat) modalCat.value = presetCat;

    const diffSelect = document.getElementById('manual-replace-filter-diff');
    if (diffSelect) diffSelect.value = 'Toate';

    const subjectSelect = document.getElementById('manual-replace-filter-subject');
    if (subjectSelect) subjectSelect.value = 'Toate';

    const subcatSelect = document.getElementById('manual-replace-filter-subcat');
    if (subcatSelect) {
        subcatSelect.style.display = 'none';
        subcatSelect.value = 'Toate';
    }

    const searchInput = document.getElementById('manual-replace-search');
    if (searchInput) searchInput.value = '';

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
}
window.openManualReplaceForPreset = openManualReplaceForPreset;

function renderPresetSelectedPreview() {
    const previewList = document.getElementById('preset-selected-preview-list');
    if (!previewList) return;

    updatePresetAutoFillButton();

    const count = presetSelectedQuestions ? presetSelectedQuestions.size : 0;
    if (count === 0) {
        previewList.innerHTML = `
            <div style="color: var(--text-muted); font-size: 13px; text-align: center; padding: 40px 16px; background: rgba(255,255,255,0.02); border-radius: 10px; border: 1px dashed rgba(255,255,255,0.08);">
                <div style="font-size: 32px; margin-bottom: 8px;">📚</div>
                <div style="font-size: 14px; font-weight: 700; color: #fff; margin-bottom: 4px;">Nicio întrebare selectată încă</div>
                <p style="margin: 0; font-size: 12px; color: var(--text-secondary);">Apasă pe "Alege Manual" pentru a selecta întrebări din bancă sau folosește "Completează Random".</p>
            </div>
        `;
        return;
    }

    if (!questionsData || questionsData.length === 0) {
        loadQuestions().then(() => renderPresetSelectedPreview());
    }

    const selectedIds = Array.from(presetSelectedQuestions);
    const questionsMap = {};
    if (Array.isArray(questionsData)) {
        questionsData.forEach(q => { 
            questionsMap[q.id] = q; 
            questionsMap[String(q.id)] = q; 
        });
    }

    previewList.innerHTML = selectedIds.map((id, index) => {
        const q = questionsMap[id] || questionsMap[String(id)];
        if (!q) {
            return `
                <div class="preset-question-card">
                    <div class="preset-card-header">
                        <div class="preset-card-badges">
                            <span style="font-weight: 800; color: var(--accent-purple);">#${index + 1}</span>
                            <span style="color: var(--text-muted); font-size: 12px;">Întrebarea #${id} se încarcă...</span>
                        </div>
                        <div class="preset-card-actions">
                            <button type="button" class="preset-btn-remove" onclick="removeQuestionFromPreset(${id})"><span>✕</span><span>Șterge</span></button>
                        </div>
                    </div>
                </div>
            `;
        }

        const R = window.AcaDeRenderer;
        const formattedCode = formatCodeText(q.code);
        const codeHtml = formattedCode ? `<div class="detail-code" style="margin: 8px 0; font-family: var(--font-code);">${R ? R.renderCodeBlockHtml(formattedCode, { subcategory: q.subcategory }) : `<pre style="margin:0;">${escapeHtml(formattedCode)}</pre>`}</div>` : '';
        const qImgs = parseImageUrls(q.image_url);
        const imageHtml = qImgs.length > 0 ? `
            <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; margin:10px auto; text-align:center; width:100%;">
                ${qImgs.map(u => `<img src="${escapeHtml(u)}" style="max-height:160px; border-radius:8px; max-width:100%; display:block; margin:0 auto; box-shadow:0 4px 10px rgba(0,0,0,0.3); cursor:zoom-in;" onclick="openAdminLightbox(this.src)" title="Click pentru mărire">`).join('')}
            </div>` : '';

        const cat = q.category || '';
        const subcat = q.subcategory || '';
        const diff = q.difficulty || 'medium';
        const diffLabel = diff === 'easy' ? 'UȘOARĂ' : (diff === 'hard' ? 'GREA' : 'MEDIE');
        const diffBadgeClass = diff === 'easy' ? 'badge-easy' : (diff === 'hard' ? 'badge-hard' : 'badge-medium');

        let opts = [];
        if (Array.isArray(q.options)) opts = q.options;
        else if (typeof q.options === 'string') try { opts = JSON.parse(q.options); } catch(e){ opts = []; }
        else if (Array.isArray(q.options_json)) opts = q.options_json;
        else if (typeof q.options_json === 'string') try { opts = JSON.parse(q.options_json); } catch(e){ opts = []; }
        if (!Array.isArray(opts)) opts = [];

        const optCodeModes = (R && R.resolveOptionsCodeModes) ? R.resolveOptionsCodeModes(opts, q.type) : [];
        const optsHtml = opts.length > 0 ? `
            <div class="preset-opts-grid">
                ${opts.map((opt, optIdx) => {
                    const isCorrect = optIdx === q.correct_index;
                    const optLetter = String.fromCharCode(65 + optIdx);
                    const isCodeOpt = optCodeModes.length > optIdx ? optCodeModes[optIdx] : (R ? R.isCodeOption(opt, q.type) : false);
                    const optInner = R ? R.renderOptionHtml(opt, q.type, q.subcategory, isCodeOpt) : escapeHtml(opt);
                    return `
                        <div class="preset-opt-row ${isCorrect ? 'opt-correct' : ''} ${isCodeOpt ? 'code-option' : ''}">
                            <span><strong>${optLetter}.</strong> ${optInner}</span>
                            ${isCorrect ? `<span style="font-size: 11px; font-weight: 700; color: #34d399; display: inline-flex; align-items: center; gap: 3px; flex-shrink: 0;">✓ Corect</span>` : ''}
                        </div>
                    `;
                }).join('')}
            </div>
        ` : '';

        return `
            <div class="preset-question-card">
                <div class="preset-card-header">
                    <div class="preset-card-badges">
                        <span style="font-weight: 800; color: var(--accent-purple); font-size: 14px; min-width: 24px;">#${index + 1}</span>
                        <span class="badge ${diffBadgeClass}" style="font-size: 10.5px; padding: 2px 7px;">${diffLabel}</span>
                        <span class="badge" style="background: rgba(255,255,255,0.07); font-size: 10.5px; padding: 2px 7px;">${escapeHtml(q.exam_type || 'Diverse')}</span>
                        ${cat ? `<span class="badge" style="background: rgba(124,106,255,0.15); color: var(--accent-purple); font-weight: 600; font-size: 10.5px; padding: 2px 7px;">${escapeHtml(cat)}</span>` : ''}
                        ${subcat ? `<span class="badge" style="background: rgba(255,255,255,0.05); font-size: 10.5px; padding: 2px 7px;">${escapeHtml(subcat)}</span>` : ''}
                        <span style="font-size: 11px; color: var(--text-muted); margin-left: 2px;">ID: #${id}</span>
                    </div>
                    <div class="preset-card-actions">
                        <button type="button" class="preset-btn-swap" onclick="swapPresetQuestionRandom(${id})" title="Schimbă aleatoriu cu altă întrebare din aceeași categorie">
                            <span>♻️</span>
                            <span>Schimbă</span>
                        </button>
                        <button type="button" class="preset-btn-replace" onclick="openManualReplaceForPreset(${id})" title="Alege manual altă întrebare din banca de date">
                            <span>✏️</span>
                            <span>Înlocuiește</span>
                        </button>
                        <button type="button" class="preset-btn-remove" onclick="removeQuestionFromPreset(${id})" title="Elimină această întrebare din test">
                            <span>✕</span>
                            <span>Șterge</span>
                        </button>
                    </div>
                </div>

                <div class="q-text" style="font-size: 14px; font-weight: 600; color: var(--text-primary); white-space: pre-wrap; word-break: break-word; line-height: 1.45;">${R ? R.renderRichTextHtml(q.text) : escapeHtml(formatQuestionText(q.text))}</div>
                ${codeHtml}
                ${imageHtml}
                ${optsHtml}
            </div>
        `;
    }).join('');

    if (window.AcaDeRenderer) window.AcaDeRenderer.enhanceContainer(previewList);
    else renderMath(previewList);
}

function removeQuestionFromPreset(qId) {
    presetSelectedQuestions.delete(Number(qId));
    presetSelectedQuestions.delete(String(qId));
    renderPresetSelectedPreview();
}

async function handleSavePresetTest(e) {
    e.preventDefault();
    const id = document.getElementById('preset-id').value;
    const title = (document.getElementById('preset-title').value || '').trim();
    const exam_type = document.getElementById('preset-category').value;
    const time_limit_minutes = parseInt(document.getElementById('preset-time-limit').value) || 0;
    const description = (document.getElementById('preset-description').value || '').trim();
    const questions_ids = Array.from(presetSelectedQuestions).map(n => Number(n));

    if (!title) {
        showToast('Te rugăm să introduci un titlu pentru testul predefinit!', true);
        return;
    }

    if (questions_ids.length === 0) {
        showToast('Selectează cel puțin o întrebare pentru acest test!', true);
        return;
    }

    const btn = document.getElementById('btn-save-preset');
    btn.disabled = true;
    btn.textContent = 'Se salvează...';

    try {
        const payload = {
            id: id || undefined,
            title,
            exam_type,
            time_limit_min: time_limit_minutes,
            time_limit_minutes,
            description,
            questions_ids
        };

        const res = await fetchWithToken(API_PRESET_TESTS, {
            method: id ? 'PUT' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || 'Eroare la salvarea testului predefinit');
        }

        showToast(id ? 'Testul predefinit a fost actualizat!' : 'Testul predefinit a fost creat cu succes!');
        closePresetModal();
        await loadPresetTests(true);
    } catch (err) {
        showToast(err.message || 'Eroare la salvare', true);
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<span>💾</span> Salvează Testul Predefinit';
    }
}

async function deletePresetTest(id, title) {
    if (!confirm(`Ești sigur că vrei să ștergi testul predefinit "${title}"?\n(Teme deja finalizate de elevi nu vor fi afectate)`)) {
        return;
    }

    try {
        const res = await fetchWithToken(`${API_PRESET_TESTS}?id=${encodeURIComponent(id)}`, {
            method: 'DELETE'
        });

        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || 'Eroare la ștergerea testului');
        }

        showToast('Testul predefinit a fost șters.');
        await loadPresetTests(true);
    } catch (e) {
        showToast(e.message || 'Eroare la ștergere', true);
    }
}

/* ==================== BULK ASSIGN TO STUDENTS ==================== */
async function openBulkAssignModal(presetId) {
    const preset = (presetTestsData || []).find(p => String(p.id) === String(presetId));
    if (!preset) {
        showToast('Testul predefinit nu a fost găsit!', true);
        return;
    }

    currentBulkAssignPreset = preset;
    const modal = document.getElementById('modal-bulk-assign');
    if (!modal) return;

    document.getElementById('bulk-assign-preset-id').value = preset.id;
    document.getElementById('bulk-assign-exam-type').value = preset.exam_type;
    
    const qCount = Array.isArray(preset.questions_ids) ? preset.questions_ids.length : 0;
    document.getElementById('bulk-assign-preset-title').textContent = `${preset.title} (${qCount} întrebări • ${preset.exam_type})`;

    initBulkAssignDateTime();

    // Ensure students are loaded
    if (!studentsData || studentsData.length === 0) {
        await loadStudents();
    }

    // Default selection: select all students with usernames
    bulkAssignSelectedStudents = new Set();
    (studentsData || []).forEach(s => {
        if (s.username) {
            bulkAssignSelectedStudents.add(s.username);
        }
    });

    const searchInput = document.getElementById('bulk-assign-student-search');
    if (searchInput) searchInput.value = '';

    renderBulkAssignStudentsList();
    modal.style.display = 'flex';
}

function closeBulkAssignModal() {
    const modal = document.getElementById('modal-bulk-assign');
    if (modal) modal.style.display = 'none';
    currentBulkAssignPreset = null;
}

function renderBulkAssignStudentsList() {
    const list = document.getElementById('bulk-assign-students-list');
    const countInfo = document.getElementById('bulk-assign-count-info');
    const submitBtn = document.getElementById('btn-bulk-assign-submit');
    if (!list) return;

    const searchTerm = (document.getElementById('bulk-assign-student-search')?.value || '').toLowerCase().trim();

    let filtered = (studentsData || []).filter(s => {
        if (!searchTerm) return true;
        const u = (s.username || '').toLowerCase();
        const n = (s.full_name || '').toLowerCase();
        return u.includes(searchTerm) || n.includes(searchTerm);
    });

    // Update count info
    const totalSelected = bulkAssignSelectedStudents.size;
    const totalStudents = (studentsData || []).length;
    if (countInfo) {
        countInfo.textContent = `${totalSelected} din ${totalStudents} elevi selectați`;
    }
    if (submitBtn) {
        submitBtn.innerHTML = `<span>🚀</span> Asignează Tema la ${totalSelected} Elevi`;
        submitBtn.disabled = totalSelected === 0;
    }

    if (filtered.length === 0) {
        list.innerHTML = '<div style="color: var(--text-muted); font-size: 13px; text-align: center; padding: 24px;">Nu s-au găsit elevi conform filtrului.</div>';
        return;
    }

    list.innerHTML = filtered.map(s => {
        const isChecked = bulkAssignSelectedStudents.has(s.username);
        const displayName = s.full_name || s.username;
        const initials = displayName.split(' ').map(w => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || 'E';
        const subBadge = getSubscriptionBadge(s.expires_at);

        return `
            <div class="student-select-item ${isChecked ? 'selected' : ''}" onclick="toggleStudentSelection('${escapeHtml(s.username)}')">
                <input type="checkbox" id="chk-student-${escapeHtml(s.username)}" ${isChecked ? 'checked' : ''} onclick="event.stopPropagation(); toggleStudentSelection('${escapeHtml(s.username)}')">
                <div class="student-select-avatar">${escapeHtml(initials)}</div>
                <div class="student-select-info">
                    <div class="student-select-name">${escapeHtml(displayName)}</div>
                </div>
                <div style="margin-left: auto;">
                    ${subBadge}
                </div>
            </div>
        `;
    }).join('');
}

function toggleStudentSelection(username) {
    if (bulkAssignSelectedStudents.has(username)) {
        bulkAssignSelectedStudents.delete(username);
    } else {
        bulkAssignSelectedStudents.add(username);
    }
    renderBulkAssignStudentsList();
}

function toggleSelectAllBulkStudents(selectAll) {
    if (selectAll) {
        const searchTerm = (document.getElementById('bulk-assign-student-search')?.value || '').toLowerCase().trim();
        (studentsData || []).forEach(s => {
            if (!searchTerm) {
                if (s.username) bulkAssignSelectedStudents.add(s.username);
            } else {
                const u = (s.username || '').toLowerCase();
                const n = (s.full_name || '').toLowerCase();
                if (u.includes(searchTerm) || n.includes(searchTerm)) {
                    if (s.username) bulkAssignSelectedStudents.add(s.username);
                }
            }
        });
    } else {
        const searchTerm = (document.getElementById('bulk-assign-student-search')?.value || '').toLowerCase().trim();
        if (!searchTerm) {
            bulkAssignSelectedStudents.clear();
        } else {
            (studentsData || []).forEach(s => {
                const u = (s.username || '').toLowerCase();
                const n = (s.full_name || '').toLowerCase();
                if (u.includes(searchTerm) || n.includes(searchTerm)) {
                    bulkAssignSelectedStudents.delete(s.username);
                }
            });
        }
    }
    renderBulkAssignStudentsList();
}

function filterBulkAssignStudentsList() {
    renderBulkAssignStudentsList();
}

async function handleBulkAssignSubmit(e) {
    e.preventDefault();
    if (!currentBulkAssignPreset) {
        showToast('Niciun test predefinit selectat!', true);
        return;
    }

    if (bulkAssignSelectedStudents.size === 0) {
        showToast('Selectează cel puțin un elev căruia să îi asignezi tema!', true);
        return;
    }

    const deadlineIso = getDateTimeFromSelects('bulk-assign');
    if (!deadlineIso) {
        showToast('Te rugăm să selectezi data și ora termenului limită!', true);
        return;
    }

    const btn = document.getElementById('btn-bulk-assign-submit');
    btn.disabled = true;
    btn.textContent = 'Se distribuie tema...';

    try {
        const studentList = Array.from(bulkAssignSelectedStudents);
        const payload = {
            action: 'bulk_assign',
            preset_id: currentBulkAssignPreset.id,
            title: currentBulkAssignPreset.title,
            exam_type: currentBulkAssignPreset.exam_type,
            questions_ids: currentBulkAssignPreset.questions_ids,
            deadline: deadlineIso,
            students: studentList,
            student_usernames: studentList
        };

        const res = await fetchWithToken(API_ASSIGNED_TESTS, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || 'Eroare la atribuirea temei');
        }

        const data = await res.json();
        const assignedCount = data.assigned_count ?? data.count ?? studentList.length;
        showToast(`Tema a fost atribuită cu succes la ${assignedCount} elevi!`);
        closeBulkAssignModal();

        // Refresh assigned tests & presets
        const asRes = await fetchWithToken(API_ASSIGNED_TESTS);
        if (asRes.ok) {
            assignedTestsData = await asRes.json();
        }
        await loadPresetTests(true);
    } catch (err) {
        showToast(err.message || 'Eroare la atribuire', true);
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<span>🚀</span> Asignează Tema la ${bulkAssignSelectedStudents.size} Elevi`;
    }
}

