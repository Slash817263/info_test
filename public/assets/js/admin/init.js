/* ==================== WINDOW EXPORTS ==================== */
window.closeQuestionModal = closeQuestionModal;
window.closePhoneModal = closePhoneModal;
window.closeStudentModal = closeStudentModal;
window.closeDetailsModal = closeDetailsModal;
window.closeAssignModal = closeAssignModal;
window.closePreviewModal = closePreviewModal;
window.closeManualSelectModal = closeManualSelectModal;
window.openQuestionModal = openQuestionModal;
window.openAssignTestModal = openAssignTestModal;
window.openStudentModal = openStudentModal;
window.openManualSelectModal = openManualSelectModal;
window.deleteStudent = deleteStudent;
window.deleteQuestion = deleteQuestion;
window.setDetailsFilter = setDetailsFilter;
window.setAssignQuickDate = setAssignQuickDate;
window.setEditDeadlineQuickDate = setEditDeadlineQuickDate;
window.updateAssignDeadlinePreview = updateAssignDeadlinePreview;
window.updateEditDeadlinePreview = updateEditDeadlinePreview;
window.updateFilterSub = updateFilterSub;
window.updateWFilterSub = updateWFilterSub;
window.updateSubcategories = updateSubcategories;
window.updateCorrectDropdown = updateCorrectDropdown;
window.addImageUrlFromInput = addImageUrlFromInput;
window.handleImageFilesSelect = handleImageFilesSelect;
window.removeQuestionImage = removeQuestionImage;
window.approveWaitingQuestion = approveWaitingQuestion;
window.approveAllWaitingQuestions = approveAllWaitingQuestions;
window.rejectWaitingQuestion = rejectWaitingQuestion;
window.editAndApproveWaitingQuestion = editAndApproveWaitingQuestion;
window.renderSituatieGrid = renderSituatieGrid;
window.closeSituatieDetail = closeSituatieDetail;
window.openSituatieDetail = openSituatieDetail;
window.togglePassword = togglePassword;
window.promptEditPhone = promptEditPhone;
window.promptResetPassword = promptResetPassword;
window.toggleManualSelection = toggleManualSelection;
window.confirmManualSelection = confirmManualSelection;
window.loadLeads = loadLeads;
window.renderQuestions = renderQuestions;
window.renderWaitingQuestions = renderWaitingQuestions;
window.renderStudents = renderStudents;
window.openSubscriptionModal = openSubscriptionModal;
window.closeSubscriptionModal = closeSubscriptionModal;
window.setSubDuration = setSubDuration;
window.setSubUnlimited = setSubUnlimited;
window.handleEditSubscriptionSubmit = handleEditSubscriptionSubmit;


// Window exposures
window.initBulkAssignDateTime = initBulkAssignDateTime;
window.setBulkAssignQuickDate = setBulkAssignQuickDate;
window.updateBulkAssignDeadlinePreview = updateBulkAssignDeadlinePreview;
window.loadPresetTests = loadPresetTests;
window.renderPresetTestsGrid = renderPresetTestsGrid;
window.openCreatePresetModal = openCreatePresetModal;
window.openEditPresetModal = openEditPresetModal;
window.closePresetModal = closePresetModal;
window.openManualSelectForPreset = openManualSelectForPreset;
window.renderPresetSelectedPreview = renderPresetSelectedPreview;
window.removeQuestionFromPreset = removeQuestionFromPreset;
window.updatePresetAutoFillButton = updatePresetAutoFillButton;
window.autoFillPresetRandomQuestions = autoFillPresetRandomQuestions;
window.swapPresetQuestionRandom = swapPresetQuestionRandom;
window.openManualReplaceForPreset = openManualReplaceForPreset;
window.handleSavePresetTest = handleSavePresetTest;
window.deletePresetTest = deletePresetTest;
window.openBulkAssignModal = openBulkAssignModal;
window.closeBulkAssignModal = closeBulkAssignModal;
window.renderBulkAssignStudentsList = renderBulkAssignStudentsList;
window.toggleStudentSelection = toggleStudentSelection;
window.toggleSelectAllBulkStudents = toggleSelectAllBulkStudents;
window.filterBulkAssignStudentsList = filterBulkAssignStudentsList;
window.handleBulkAssignSubmit = handleBulkAssignSubmit;
window.renderManualSelectionList = renderManualSelectionList;
window.loadMoreManualQuestions = loadMoreManualQuestions;
window.openManualReplaceModal = openManualReplaceModal;
window.closeManualReplaceModal = closeManualReplaceModal;
window.renderManualReplaceList = renderManualReplaceList;
window.loadMoreManualReplaceQuestions = loadMoreManualReplaceQuestions;


document.addEventListener('DOMContentLoaded', () => {
    loadSituatie();
    loadWaitingQuestions();
    loadLeads();
    loadPresetTests();
    loadQuestionsCounts();

    // Debounce search inputs for smooth UI rendering
    const searchInputs = [
        { id: 'filter-search', fn: renderQuestions },
        { id: 'search-situatie-student', fn: renderSituatieGrid },
        { id: 'search-students-list', fn: renderStudents },
        { id: 'search-presets', fn: renderPresetTestsGrid },
        { id: 'w-filter-search', fn: renderWaitingQuestions },
        { id: 'bulk-assign-student-search', fn: filterBulkAssignStudentsList },
        { id: 'manual-search', fn: renderManualSelectionList },
        { id: 'manual-replace-search', fn: renderManualReplaceList }
    ];

    searchInputs.forEach(({ id, fn }) => {
        const el = document.getElementById(id);
        if (el) {
            el.removeAttribute('onkeyup');
            el.addEventListener('input', debounce(() => fn(), 180));
        }
    });

    // Wire up preset select questions button
    const btnPresetSelectQuestions = document.getElementById('btn-preset-select-questions');
    if (btnPresetSelectQuestions) {
        btnPresetSelectQuestions.addEventListener('click', (e) => {
            e.preventDefault();
            openManualSelectForPreset();
        });
    }

    // Wire up preset random auto-fill button
    const btnPresetAutoFill = document.getElementById('btn-preset-auto-fill');
    if (btnPresetAutoFill) {
        btnPresetAutoFill.addEventListener('click', (e) => {
            e.preventDefault();
            autoFillPresetRandomQuestions();
        });
    }

    // Wire up preset target count input
    const presetTargetInput = document.getElementById('preset-target-count');
    if (presetTargetInput) {
        presetTargetInput.addEventListener('input', () => {
            updatePresetAutoFillButton();
        });
    }

    // Wire up preset category change
    const presetCatSelect = document.getElementById('preset-category');
    if (presetCatSelect) {
        presetCatSelect.addEventListener('change', () => {
            updatePresetAutoFillButton();
        });
    }

    // Auto-mask for zz/ll/aaaa date input
    const subDateInput = document.getElementById('sub-exact-date');
    if (subDateInput) {
        subDateInput.addEventListener('input', function() {
            let v = this.value.replace(/\D/g, '');
            if (v.length > 8) v = v.substring(0, 8);
            if (v.length >= 5) {
                this.value = `${v.substring(0, 2)}/${v.substring(2, 4)}/${v.substring(4)}`;
            } else if (v.length >= 3) {
                this.value = `${v.substring(0, 2)}/${v.substring(2)}`;
            } else {
                this.value = v;
            }
        });
    }

    // Initialize Drag & Drop and Paste Handlers for Question Modal Images
    initImageDropAndPasteHandlers();
});