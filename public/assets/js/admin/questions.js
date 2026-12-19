/* ==================== INTREBARI CMS ==================== */

function updateFilterCounts() {
    const catSelect = document.getElementById('filter-cat');
    if (!catSelect) return;
    const currentCat = catSelect.value;
    catSelect.innerHTML = '<option value="">Toate categoriile</option>';
    Object.keys(subcategoriesMap).forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = cat;
        if (cat === currentCat) opt.selected = true;
        catSelect.appendChild(opt);
    });
}

function initFilters() {
    const catSelect = document.getElementById('filter-cat');
    catSelect.innerHTML = '<option value="">Toate categoriile</option>';
    Object.keys(subcategoriesMap).forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat; opt.textContent = cat;
        catSelect.appendChild(opt);
    });
}

function updateFilterSub() {
    const cat = document.getElementById('filter-cat').value;
    const subSelect = document.getElementById('filter-sub');
    subSelect.innerHTML = '<option value="">Toate subcategoriile</option>';
    if (cat && subcategoriesMap[cat]) {
        subcategoriesMap[cat].forEach(s => {
            const opt = document.createElement('option');
            opt.value = s; opt.textContent = s;
            subSelect.appendChild(opt);
        });
    }
}

async function loadQuestions() {
    try {
        initFilters();
        const res = await fetchWithToken(API_QUESTIONS + '?admin=true');
        if (!res.ok) throw new Error();
        questionsData = await res.json();

        // ADDED DYNAMIC COUNTS
        cachedQuestionCounts = null;
        if (typeof updateCachedQuestionCounts === 'function') updateCachedQuestionCounts(true);
        if (typeof updateFilterCounts === 'function') updateFilterCounts();
        const loadingEl = document.getElementById('loading-questions');
        if (loadingEl) loadingEl.style.display = 'none';

        if (questionsData.length === 0) {
            const emptyEl = document.getElementById('empty-questions');
            if (emptyEl) emptyEl.style.display = 'block';
        } else {
            const wrapEl = document.getElementById('wrapper-questions');
            if (wrapEl) wrapEl.style.display = 'block';
            if (document.getElementById('filter-cat')) renderQuestions();
        }
    } catch (e) {
        const loadingEl = document.getElementById('loading-questions');
        if (loadingEl) loadingEl.innerHTML = `<p style="color:var(--accent-red)">Eroare la încărcare întrebări.</p>`;
    }
}

let lazySubcategoryQuestions = {};

function renderQuestionItemHtml(q) {
    const diffMap = { easy: { l: 'Ușor', c: 'badge-easy' }, medium: { l: 'Mediu', c: 'badge-medium' }, hard: { l: 'Greu', c: 'badge-hard' } };
    const df = diffMap[q.difficulty] || { l: q.difficulty, c: 'badge-easy' };
    const typeLabel = q.type === 'code' ? 'Cod' : 'Grilă';

    return `
                <div class="question-item">
                    <div style="flex:1">
                        <div class="q-meta">
                            <span style="font-family:var(--font-code); color:var(--text-muted); font-size:12px;">#${q.id}</span>
                            <span class="badge ${df.c}">${df.l}</span>
                            <span class="badge" style="background:rgba(102,126,234,0.15); color:var(--accent-blue)">${typeLabel}</span>
                        </div>
                        <div class="q-text">${window.AcaDeRenderer ? window.AcaDeRenderer.renderRichTextHtml(q.text) : escapeHtml(formatQuestionText(q.text))}</div>
                    </div>
                    <div class="actions">
                        <button class="btn btn-edit" onclick="editQuestion(${q.id})">Editează</button>
                        <button class="btn btn-danger" onclick="deleteQuestion(${q.id})">Șterge</button>
                    </div>
                </div>
            `;
}

function toggleSubcategory(id) {
    const el = document.getElementById('sub-list-' + id);
    if (!el) return;
    if (el.classList.contains('open')) {
        el.classList.remove('open');
    } else {
        if (el.dataset.rendered !== '1') {
            const qs = lazySubcategoryQuestions[id] || [];
            el.innerHTML = qs.map(renderQuestionItemHtml).join('');
            el.dataset.rendered = '1';
            if (window.AcaDeRenderer) window.AcaDeRenderer.enhanceContainer(el);
            else renderMath(el);
        }
        el.classList.add('open');
    }
}


function updateCachedQuestionCounts(force = false) {
    if (!cachedQuestionCounts || force) {
        cachedQuestionCounts = { 'Initial': 0, 'Academie': 0, 'Poli': 0, 'BAC': 0, 'Diverse': 0, 'Toate': questionsData.length };
        questionsData.forEach(q => {
            const qType = q.exam_type || 'Diverse';
            ['Initial', 'Academie', 'Poli', 'BAC', 'Diverse'].forEach(tab => {
                if (qType.includes(tab)) cachedQuestionCounts[tab]++;
            });
        });
    }

    // Update pill badges
    ['Initial', 'Academie', 'Poli', 'BAC', 'Diverse', 'Toate'].forEach(tab => {
        const pillEl = document.getElementById(`pill-count-${tab}`);
        if (pillEl) pillEl.textContent = cachedQuestionCounts[tab];
    });

    const totalEl = document.getElementById('badge-total-questions-count');
    if (totalEl) totalEl.textContent = questionsData.length;
}

function renderQuestions() {
    const wrapper = document.getElementById('wrapper-questions');
    const fCat = document.getElementById('filter-cat').value;
    const fSub = document.getElementById('filter-sub').value;
    const fDiff = document.getElementById('filter-diff').value;
    const fSearch = normalizeSearchText(document.getElementById('filter-search').value);

    // Update pill badges and dropdown badges using cached counts
    updateCachedQuestionCounts(false);

    // Filter data for the current view
    const filtered = questionsData.filter(q => {
        const qType = q.exam_type || 'Diverse';
        if (!qType.includes(currentExamTab) && currentExamTab !== 'Toate') return false;
        if (fCat && q.category !== fCat) return false;
        if (fSub && q.subcategory !== fSub) return false;
        if (fDiff && q.difficulty !== fDiff) return false;
        if (fSearch && !normalizeSearchText(q.text || '').includes(fSearch)) return false;
        return true;
    });

    if (filtered.length === 0) {
        wrapper.style.display = 'none';
        document.getElementById('empty-questions').style.display = 'block';
        return;
    }

    document.getElementById('empty-questions').style.display = 'none';
    wrapper.style.display = 'block';

    // Group by category -> subcategory
    const grouped = {};
    filtered.forEach(q => {
        const c = q.category || 'Altele';
        const s = q.subcategory || 'Fără subcategorie';
        if (!grouped[c]) grouped[c] = {};
        if (!grouped[c][s]) grouped[c][s] = [];
        grouped[c][s].push(q);
    });

    lazySubcategoryQuestions = {};
    const htmlArr = [];
    let subIdCounter = 0;

    // Define the canonical order from subcategoriesMap + any 'Altele'
    const orderedCategories = Object.keys(subcategoriesMap);
    Object.keys(grouped).forEach(cat => {
        if (!orderedCategories.includes(cat)) orderedCategories.push(cat);
    });

    orderedCategories.forEach(cat => {
        if (!grouped[cat]) return; // no questions for this category

        htmlArr.push(`<div class="category-group">`);

        // Calc total in category
        let catTotal = 0;
        Object.values(grouped[cat]).forEach(arr => catTotal += arr.length);

        htmlArr.push(`<div class="category-header">
                    <span>${escapeHtml(cat)}</span>
                    <span style="font-size:12px; font-weight:600; color:var(--text-secondary)">${catTotal} întrebări</span>
                </div>`);

        const orderedSubcategories = subcategoriesMap[cat] ? [...subcategoriesMap[cat]] : [];
        Object.keys(grouped[cat]).forEach(sub => {
            if (!orderedSubcategories.includes(sub)) orderedSubcategories.push(sub);
        });

        orderedSubcategories.forEach(sub => {
            if (!grouped[cat][sub]) return;
            const qs = grouped[cat][sub];

            subIdCounter++;
            lazySubcategoryQuestions[subIdCounter] = qs;
            // Lazy-rendering: when collapsed, render placeholder container and hydrate on first expand
            const shouldAutoOpen = (fSub !== '' || fSearch !== '');
            const autoOpen = shouldAutoOpen ? 'open' : '';

            htmlArr.push(`<div class="subcategory-group">
                        <div class="subcategory-header" onclick="toggleSubcategory(${subIdCounter})">
                            <span>${escapeHtml(sub)}</span>
                            <span>${qs.length} <span style="font-size:10px">▼</span></span>
                        </div>
                        <div class="questions-list ${autoOpen}" id="sub-list-${subIdCounter}" data-rendered="${shouldAutoOpen ? '1' : '0'}">`);

            if (shouldAutoOpen) {
                const INITIAL_CAP = 50;
                const slice = qs.slice(0, INITIAL_CAP);
                htmlArr.push(slice.map(renderQuestionItemHtml).join(''));
                if (qs.length > INITIAL_CAP) {
                    htmlArr.push(`<div style="text-align:center; padding:12px;"><button type="button" class="btn btn-secondary" onclick="renderAllSubcategoryQuestions(${subIdCounter}, this)">⬇️ Încarcă restul (${qs.length - INITIAL_CAP} întrebări)</button></div>`);
                }
            }

            htmlArr.push(`</div></div>`);
        });
        htmlArr.push(`</div>`);
    });

    wrapper.innerHTML = htmlArr.join('');
    if (fSub !== '' || fSearch !== '') {
        if (window.AcaDeRenderer) window.AcaDeRenderer.enhanceContainer(wrapper);
        else renderMath(wrapper);
    }
}

function renderAllSubcategoryQuestions(subId, btnEl) {
    const listEl = document.getElementById(`sub-list-${subId}`);
    const qs = lazySubcategoryQuestions[subId] || [];
    if (!listEl || qs.length <= 50) return;
    if (btnEl && btnEl.parentElement) btnEl.parentElement.remove();
    const restHtml = qs.slice(50).map(renderQuestionItemHtml).join('');
    listEl.insertAdjacentHTML('beforeend', restHtml);
    if (window.AcaDeRenderer) window.AcaDeRenderer.enhanceContainer(listEl);
    else renderMath(listEl);
}
window.renderAllSubcategoryQuestions = renderAllSubcategoryQuestions;

async function deleteQuestion(id) {
    if (!confirm("Sigur ștergi întrebarea din baza de date?")) return;
    try {
        const res = await fetchWithToken(`${API_MANAGE_Q}?id=${id}`, { method: 'DELETE' });
        if (res.ok) {
            showToast('Întrebare ștearsă!');
            questionsData = questionsData.filter(q => q.id !== id);
            cachedQuestionCounts = null;
            updateCachedQuestionCounts(true);
            renderQuestions();
        } else {
            let errMsg = 'Eroare la ștergere';
            try {
                const err = await res.json();
                if (err.error) errMsg = err.error;
            } catch (e) { }
            showToast(errMsg, true);
        }
    } catch (e) { showToast('Eroare de rețea', true); }
}

/* ==================== CMS MODAL LOGIC ==================== */
function updateSubcategories(selectedSub = '') {
    const cat = document.getElementById('q-category').value;
    const subSel = document.getElementById('q-subcategory');
    if (!subSel) return;
    subSel.innerHTML = '<option value="">-- Alege Subcategorie --</option>';
    if (cat && subcategoriesMap[cat]) {
        subcategoriesMap[cat].forEach(s => {
            const opt = document.createElement('option');
            opt.value = s; opt.textContent = s;
            subSel.appendChild(opt);
        });
    }
    if (selectedSub) {
        const normSelected = String(selectedSub).trim().toLowerCase();
        const match = Array.from(subSel.options).find(o => o.value.trim().toLowerCase() === normSelected);
        if (match) {
            subSel.value = match.value;
        } else {
            const customOpt = document.createElement('option');
            customOpt.value = String(selectedSub).trim();
            customOpt.textContent = String(selectedSub).trim();
            subSel.appendChild(customOpt);
            subSel.value = customOpt.value;
        }
    }
}


function initCodeMirror() {
    if (!cmEditor) {
        cmEditor = CodeMirror.fromTextArea(document.getElementById('q-code'), {
            mode: "text/x-c++src",
            theme: "dracula",
            lineNumbers: true,
            viewportMargin: Infinity
        });
    }
}

function updateCorrectDropdown(forceSelectIdx = null) {
    const correctSelect = document.getElementById('q-correct');
    if (!correctSelect) return;

    const optInputs = [
        document.getElementById('q-opt-0') ? document.getElementById('q-opt-0').value.trim() : '',
        document.getElementById('q-opt-1') ? document.getElementById('q-opt-1').value.trim() : '',
        document.getElementById('q-opt-2') ? document.getElementById('q-opt-2').value.trim() : '',
        document.getElementById('q-opt-3') ? document.getElementById('q-opt-3').value.trim() : '',
        document.getElementById('q-opt-4') ? document.getElementById('q-opt-4').value.trim() : '',
        document.getElementById('q-opt-5') ? document.getElementById('q-opt-5').value.trim() : ''
    ];

    let lastFilledIdx = -1;
    for (let i = 0; i < optInputs.length; i++) {
        if (optInputs[i] !== '') lastFilledIdx = i;
    }

    const availableCount = Math.max(2, lastFilledIdx + 1);
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];

    const currentVal = forceSelectIdx !== null ? forceSelectIdx : parseInt(correctSelect.value || '0');

    let html = '';
    for (let i = 0; i < availableCount; i++) {
        html += `<option value="${i}">Opțiunea ${letters[i]}</option>`;
    }
    correctSelect.innerHTML = html;

    if (currentVal >= 0 && currentVal < availableCount) {
        correctSelect.value = String(currentVal);
    } else {
        correctSelect.value = '0';
    }
}
window.updateCorrectDropdown = updateCorrectDropdown;

function isSafeImageUrl(url) {
    if (typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed) return false;
    return /^(https?:\/\/|\/|data:image\/(png|jpe?g|gif|webp|bmp);base64,|blob:)/i.test(trimmed);
}

function parseImageUrls(imageVal) {
    if (!imageVal) return [];
    let urls = [];
    if (Array.isArray(imageVal)) {
        urls = imageVal;
    } else if (typeof imageVal === 'string') {
        const trimmed = imageVal.trim();
        if (!trimmed) return [];
        if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
            try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) urls = parsed;
            } catch (e) { }
        } else if (trimmed.includes('\n')) {
            urls = trimmed.split('\n').map(s => s.trim());
        } else if (trimmed.includes(',') && !trimmed.startsWith('data:')) {
            urls = trimmed.split(',').map(s => s.trim());
        } else {
            urls = [trimmed];
        }
    }
    return urls.filter(isSafeImageUrl);
}
window.isSafeImageUrl = isSafeImageUrl;
window.parseImageUrls = parseImageUrls;


function addDroppedOrPastedFiles(files, sourceDesc = 'Fișier') {
    if (!files || files.length === 0) return;
    let addedCount = 0;
    for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (!file.type.startsWith('image/') && !file.name.match(/\.(png|jpe?g|webp|gif|bmp|svg)$/i)) {
            continue;
        }
        if (file.size > 5 * 1024 * 1024) {
            showToast(`Fișierul ${file.name || 'atașat'} depășește limita de 5MB!`, true);
            continue;
        }

        let previewUrl = '';
        try {
            previewUrl = URL.createObjectURL(file);
        } catch (e) {
            console.warn('URL.createObjectURL failed:', e);
        }

        const imgObj = { type: 'file', file, previewUrl };
        currentQuestionImages.push(imgObj);
        addedCount++;

        // Convert immediately to DataURL (base64) so thumbnail displays 100% reliably in all browsers and under any CSP
        if (window.FileReader) {
            const reader = new FileReader();
            reader.onload = (e) => {
                imgObj.previewUrl = e.target.result;
                renderQuestionImagesManager();
            };
            reader.readAsDataURL(file);
        }
    }
    if (addedCount > 0) {
        renderQuestionImagesManager();
        if (sourceDesc === 'Clipboard') {
            showToast('📋 Imagine adăugată din Clipboard / Snipping Tool!');
        } else if (sourceDesc === 'Drag & Drop') {
            showToast(`📥 ${addedCount} ${addedCount === 1 ? 'imagine adăugată' : 'imagini adăugate'} prin Drag & Drop!`);
        }
    }
}
window.addDroppedOrPastedFiles = addDroppedOrPastedFiles;

function openAdminLightbox(url) {
    if (!url) return;
    const modal = document.getElementById('admin-lightbox-modal');
    const img = document.getElementById('admin-lightbox-img');
    if (modal && img) {
        img.src = url;
        modal.style.display = 'flex';
    }
}
window.openAdminLightbox = openAdminLightbox;

function closeAdminLightbox() {
    const modal = document.getElementById('admin-lightbox-modal');
    if (modal) {
        modal.style.display = 'none';
        const img = document.getElementById('admin-lightbox-img');
        if (img) img.src = '';
    }
}
window.closeAdminLightbox = closeAdminLightbox;

window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        closeAdminLightbox();
    }
});

function renderQuestionImagesManager() {
    const list = document.getElementById('q-images-preview-list');
    const badge = document.getElementById('q-images-count-badge');
    if (!list) return;

    if (badge) {
        badge.textContent = `${currentQuestionImages.length} ${currentQuestionImages.length === 1 ? 'imagine' : 'imagini'}`;
    }

    if (currentQuestionImages.length === 0) {
        list.innerHTML = `
            <div class="q-img-drop-empty" onclick="document.getElementById('q-image-files').click()">
                <div class="q-img-drop-icon">📥 ✂️ 📋</div>
                <div class="q-img-drop-title">Trage & plasează imagini aici sau apasă <kbd>Ctrl + V</kbd></div>
                <div class="q-img-drop-sub">Suportă capturi din Snipping Tool / Clipboard, fișiere PNG, JPG, WebP (max 5MB)</div>
            </div>
        `;
        return;
    }

    let cardsHtml = currentQuestionImages.map((img, idx) => {
        const displaySrc = img.type === 'file' ? img.previewUrl : img.url;
        const label = img.type === 'file' ? (img.file ? img.file.name : 'Fișier nou') : 'Link Web';
        return `
            <div class="q-img-card">
                <img src="${escapeHtml(displaySrc)}" alt="Imagine ${idx + 1}" onclick="openAdminLightbox(this.src)" style="cursor:zoom-in;" title="Click pentru mărire imagine (ESC pentru a închide)">
                <div class="q-img-info" title="${escapeHtml(label)}">#${idx + 1} ${escapeHtml(label)}</div>
                <button type="button" class="q-img-del-btn" onclick="removeQuestionImage(${idx})">🗑️ Șterge</button>
            </div>
        `;
    }).join('');

    cardsHtml += `
        <div class="q-img-card q-img-card-add" onclick="document.getElementById('q-image-files').click()" title="Apasă pentru a alege fișier, trage imagini sau apasă Ctrl+V">
            <div style="font-size: 24px; margin-bottom: 2px;">➕</div>
            <div style="font-size: 11px; font-weight: 700; color: var(--accent-purple);">Adaugă / Paste</div>
            <div style="font-size: 9px; color: var(--text-muted); text-align: center;">Trage fișiere sau <kbd style="background:rgba(255,255,255,0.1); padding:1px 3px; border-radius:3px;">Ctrl+V</kbd></div>
        </div>
    `;

    list.innerHTML = cardsHtml;
}
window.renderQuestionImagesManager = renderQuestionImagesManager;

function removeQuestionImage(idx) {
    if (idx >= 0 && idx < currentQuestionImages.length) {
        currentQuestionImages.splice(idx, 1);
        renderQuestionImagesManager();
    }
}
window.removeQuestionImage = removeQuestionImage;

function addImageUrlFromInput() {
    const input = document.getElementById('q-image-url-input');
    if (!input) return;
    const url = input.value.trim();
    if (!url) {
        showToast('Introdu un URL valid pentru imagine', true);
        return;
    }
    currentQuestionImages.push({ type: 'url', url });
    input.value = '';
    renderQuestionImagesManager();
}
window.addImageUrlFromInput = addImageUrlFromInput;

function handleImageFilesSelect(e) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    addDroppedOrPastedFiles(files, 'Fișiere');
    e.target.value = '';
}
window.handleImageFilesSelect = handleImageFilesSelect;

function initImageDropAndPasteHandlers() {
    const dropzone = document.getElementById('q-images-preview-list');
    const modalQ = document.getElementById('modal-question');

    if (dropzone) {
        ['dragenter', 'dragover'].forEach(eventName => {
            dropzone.addEventListener(eventName, (e) => {
                e.preventDefault();
                e.stopPropagation();
                dropzone.classList.add('drag-over');
            });
        });

        ['dragleave', 'dragend', 'drop'].forEach(eventName => {
            dropzone.addEventListener(eventName, (e) => {
                e.preventDefault();
                e.stopPropagation();
                dropzone.classList.remove('drag-over');
            });
        });

        dropzone.addEventListener('drop', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropzone.classList.remove('drag-over');
            if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                addDroppedOrPastedFiles(e.dataTransfer.files, 'Drag & Drop');
            }
        });
    }

    // Global Paste Listener (Snipping tool / clipboard screenshots)
    window.addEventListener('paste', (e) => {
        // Only trigger when modal-question is active/open
        if (!modalQ || modalQ.style.display === 'none') return;

        const clipboardData = e.clipboardData || window.clipboardData;
        if (!clipboardData) return;

        const items = clipboardData.items;
        const imageFiles = [];

        if (items) {
            for (let i = 0; i < items.length; i++) {
                const item = items[i];
                if (item.type.indexOf('image') !== -1) {
                    const blob = item.getAsFile();
                    if (blob) {
                        const timeStamp = new Date().toISOString().replace(/[:.]/g, '-').slice(11, 19);
                        const file = new File([blob], `snippet-${timeStamp}.png`, { type: blob.type || 'image/png' });
                        imageFiles.push(file);
                    }
                }
            }
        } else if (clipboardData.files) {
            for (let i = 0; i < clipboardData.files.length; i++) {
                const file = clipboardData.files[i];
                if (file.type.startsWith('image/')) {
                    imageFiles.push(file);
                }
            }
        }

        if (imageFiles.length > 0) {
            e.preventDefault(); // Prevent pasting binary / weird text if input is focused
            addDroppedOrPastedFiles(imageFiles, 'Clipboard');
        }
    });
}
window.initImageDropAndPasteHandlers = initImageDropAndPasteHandlers;

function normalizeDifficulty(diff) {
    if (!diff) return 'medium';
    const d = String(diff).trim().toLowerCase();
    if (d === 'easy' || d === 'usor' || d === 'usoara' || d === 'ușor' || d === 'ușoară') return 'easy';
    if (d === 'medium' || d === 'mediu' || d === 'medie') return 'medium';
    if (d === 'hard' || d === 'greu' || d === 'grea') return 'hard';
    return 'medium';
}
window.normalizeDifficulty = normalizeDifficulty;

function openQuestionModal(q = null) {
    const m = document.getElementById('modal-question');
    m.style.display = 'flex';
    document.getElementById('modal-title').textContent = q ? 'Editează Întrebare' : 'Adaugă Întrebare Nouă';

    if (q) {
        document.getElementById('q-id').value = q.id || '';
        const examTypes = (q.exam_type || 'Diverse').split(',').map(s => s.trim().toLowerCase());
        document.querySelectorAll('.q-exam-cb').forEach(cb => {
            cb.checked = examTypes.includes(cb.value.toLowerCase());
        });

        document.getElementById('q-category').value = q.category ? q.category.trim() : '';
        updateSubcategories(q.subcategory ? q.subcategory.trim() : '');

        const normDiff = normalizeDifficulty(q.difficulty);
        const diffSelect = document.getElementById('q-difficulty');
        if (diffSelect) {
            diffSelect.value = normDiff;
            // Fallback if not matched: force first or medium
            if (!diffSelect.value) diffSelect.value = 'medium';
        }
        
        // Preserve 'grid', 'code', or legacy 'choice'
        const rawType = String(q.type || 'grid').trim().toLowerCase();
        const qTypeVal = (rawType === 'code' || rawType === 'grid' || rawType === 'choice') ? rawType : 'grid';
        document.getElementById('q-type').value = qTypeVal;
        
        document.getElementById('q-text').value = q.text || '';

        currentQuestionImages = parseImageUrls(q.image_url).map(url => ({ type: 'url', url }));
        renderQuestionImagesManager();

        let opts = q.options_json || q.options || [];
        if (typeof opts === 'string') {
            try { opts = JSON.parse(opts); } catch (e) { opts = []; }
        }
        if (!Array.isArray(opts)) opts = [];

        for (let i = 0; i < 6; i++) {
            const el = document.getElementById(`q-opt-${i}`);
            if (el) el.value = (opts[i] !== undefined && opts[i] !== null) ? opts[i] : '';
        }

        const correctIdx = (q.correct_index !== undefined && q.correct_index !== null) ? parseInt(q.correct_index) : 0;
        updateCorrectDropdown(isNaN(correctIdx) ? 0 : correctIdx);

        document.getElementById('q-hint').value = q.hint || q.explanation || '';

        setTimeout(() => {
            initCodeMirror();
            cmEditor.setValue(q.code || '');
            cmEditor.refresh();
        }, 50);
    } else {
        document.getElementById('question-form').reset();
        document.getElementById('q-id').value = '';
        document.getElementById('q-hint').value = '';
        currentQuestionImages = [];
        renderQuestionImagesManager();
        document.getElementById('q-opt-0').value = '';
        document.getElementById('q-opt-1').value = '';
        document.getElementById('q-opt-2').value = '';
        document.getElementById('q-opt-3').value = '';
        document.getElementById('q-opt-4').value = '';
        document.getElementById('q-opt-5').value = '';

        const examTypes = currentExamTab === 'Toate' ? ['Diverse'] : [currentExamTab];
        document.querySelectorAll('.q-exam-cb').forEach(cb => {
            cb.checked = examTypes.includes(cb.value);
        });
        updateSubcategories();
        updateCorrectDropdown(0);

        // Default to Grilă Standard for new questions
        document.getElementById('q-type').value = 'grid';

        setTimeout(() => {
            initCodeMirror();
            cmEditor.setValue('');
            cmEditor.refresh();
        }, 50);
    }
}

function closeQuestionModal() {
    document.getElementById('modal-question').style.display = 'none';
    currentWaitingEditId = null; // cleared on close
}

function editQuestion(id) {
    const q = questionsData.find(x => x.id === id);
    if (q) openQuestionModal(q);
}

document.getElementById('question-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('q-id').value;
    const method = id ? 'PUT' : 'POST';
    const url = id ? `${API_MANAGE_Q}?id=${id}` : API_MANAGE_Q;
    const codeVal = cmEditor ? cmEditor.getValue().trim() : '';

    const optInputs = [
        document.getElementById('q-opt-0').value.trim(),
        document.getElementById('q-opt-1').value.trim(),
        document.getElementById('q-opt-2').value.trim(),
        document.getElementById('q-opt-3').value.trim(),
        document.getElementById('q-opt-4').value.trim(),
        document.getElementById('q-opt-5').value.trim()
    ];

    let hasGap = false;
    let trailing = false;
    const options_json = [];
    for (let i = 0; i < optInputs.length; i++) {
        if (optInputs[i] !== '') {
            if (trailing) {
                hasGap = true;
                break;
            }
            options_json.push(optInputs[i]);
        } else {
            trailing = true;
        }
    }

    if (hasGap) {
        showToast('Variantele de răspuns trebuie completate în ordine (nu lăsa spații goale între opțiuni)!', true);
        return;
    }

    if (options_json.length < 2) {
        showToast('Trebuie să completezi cel puțin 2 variante de răspuns (A și B)!', true);
        return;
    }

    const correct_index = parseInt(document.getElementById('q-correct').value);
    if (isNaN(correct_index) || correct_index < 0 || correct_index >= options_json.length) {
        showToast('Răspunsul corect selectat este invalid pentru numărul de opțiuni completate!', true);
        return;
    }

    const btnSave = document.getElementById('btn-save-q');
    btnSave.disabled = true;
    btnSave.textContent = 'Se procesează...';

    try {
        // Upload any new image files in currentQuestionImages
        const finalUrls = [];
        for (let i = 0; i < currentQuestionImages.length; i++) {
            const imgObj = currentQuestionImages[i];
            if (imgObj.type === 'file' && imgObj.file) {
                btnSave.textContent = `Se încarcă imaginea ${i + 1}/${currentQuestionImages.length}...`;
                const base64data = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result.split(',')[1]);
                    reader.onerror = reject;
                    reader.readAsDataURL(imgObj.file);
                });

                const uploadRes = await fetchWithToken('/.netlify/functions/upload-image', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        filename: imgObj.file.name,
                        contentType: imgObj.file.type,
                        base64data
                    })
                });

                if (!uploadRes.ok) {
                    throw new Error(`Eroare la încărcarea imaginii ${imgObj.file.name}`);
                }
                const { publicUrl } = await uploadRes.json();
                finalUrls.push(publicUrl);
            } else if (imgObj.url) {
                finalUrls.push(imgObj.url);
            }
        }

        let imageFieldValue = null;
        if (finalUrls.length === 1) {
            imageFieldValue = finalUrls[0];
        } else if (finalUrls.length > 1) {
            imageFieldValue = JSON.stringify(finalUrls);
        }

        const payload = {
            exam_type: Array.from(document.querySelectorAll('.q-exam-cb')).filter(cb => cb.checked).map(cb => cb.value).join(', '),
            category: document.getElementById('q-category').value,
            subcategory: document.getElementById('q-subcategory').value,
            difficulty: document.getElementById('q-difficulty').value,
            type: document.getElementById('q-type').value,
            text: document.getElementById('q-text').value,
            image_url: imageFieldValue,
            hint: document.getElementById('q-hint').value.trim() || null,
            code: codeVal ? codeVal : null,
            options_json: options_json,
            correct_index: correct_index
        };

        btnSave.textContent = 'Se salvează...';
        const res = await fetchWithToken(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            let errMsg = 'Eroare la salvare!';
            try {
                const errData = await res.json();
                if (errData.error) errMsg = errData.error;
                if (errData.details) errMsg += `: ${errData.details}`;
            } catch (err) { }
            throw new Error(errMsg);
        }
        const isWaitingApproval = !!currentWaitingEditId;
        if (isWaitingApproval) {
            await deleteWaitingQuestionSilent(currentWaitingEditId);
            currentWaitingEditId = null;
            showToast('Întrebare aprobată și adăugată în baza de date!');
        } else {
            showToast(id ? 'Întrebare actualizată!' : 'Întrebare adăugată!');
        }
        closeQuestionModal();
        loadQuestions(); // refresh list
    } catch (e) {
        console.error('Error saving question:', e);
        showToast(e.message || 'Eroare la salvare!', true);
    } finally {
        document.getElementById('btn-save-q').disabled = false;
        document.getElementById('btn-save-q').textContent = 'Salvează Întrebarea';
    }
});

// Close modal on outside click
// Removed to prevent accidental close
// document.getElementById('modal-question').addEventListener('click', (e) => {
//     if (e.target.id === 'modal-question') closeQuestionModal();
// });
document.getElementById('modal-details').addEventListener('click', (e) => {
    if (e.target.id === 'modal-details') closeDetailsModal();
});




/* ==================== INITIALIZATION ==================== */
async function loadQuestionsCounts() {
    try {
        const res = await fetchWithToken(API_QUESTIONS + '?admin=true&type=counts');
        if (res.ok) {
            const counts = await res.json();
            let sumTabs = 0;
            ['Initial', 'Academie', 'Poli', 'BAC', 'Diverse'].forEach(tab => {
                const c = counts[tab] || 0;
                sumTabs += c;
                const pillEl = document.getElementById(`pill-count-${tab}`);
                if (pillEl) pillEl.textContent = c;
            });
            const uniqueTotal = (typeof counts.total === 'number') ? counts.total : sumTabs;
            const pillToate = document.getElementById('pill-count-Toate');
            if (pillToate) pillToate.textContent = uniqueTotal;
            const totalEl = document.getElementById('badge-total-questions-count');
            if (totalEl) totalEl.textContent = uniqueTotal;
        }
    } catch (e) {
        console.warn('Eroare loadQuestionsCounts:', e);
    }
}

