/**
 * Unified content formatting, math protection, code highlighting,
 * and option rendering helper for AcaDE-QUIZ (Student SPA, Admin, Node tests).
 */
(function (root, factory) {
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = factory();
    } else {
        root.AcaDeRenderer = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function escapeHtml(text) {
        if (text === null || text === undefined) return '';
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function escapeHtmlPreserveQuotes(text) {
        if (text === null || text === undefined) return '';
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    function isEscaped(str, index) {
        let backslashes = 0;
        let i = index - 1;
        while (i >= 0 && str[i] === '\\') {
            backslashes++;
            i--;
        }
        return (backslashes % 2) === 1;
    }

    function findClosingInlineDollar(str, startIndex) {
        for (let i = startIndex; i < str.length; i++) {
            if (str[i] === '$' && !isEscaped(str, i)) {
                if (str[i + 1] === '$') {
                    // Skip double-dollar inside scan only if not closing
                    continue;
                }
                return i;
            }
            if (str[i] === '\n' && str[i + 1] === '\n') {
                // Do not span across blank paragraphs for inline $...$
                return -1;
            }
        }
        return -1;
    }

    function findClosingToken(str, startIndex, token) {
        let idx = str.indexOf(token, startIndex);
        while (idx !== -1) {
            if (!isEscaped(str, idx)) return idx;
            idx = str.indexOf(token, idx + token.length);
        }
        return -1;
    }

    /**
     * Splits raw text into alternating 'text' and 'math' segments.
     * Unmatched delimiters degrade safely to plain 'text'.
     */
    function splitMathSegments(rawText) {
        if (rawText === null || rawText === undefined) return [];
        const str = String(rawText);
        if (!str) return [];

        const segments = [];
        let cursor = 0;
        let textStart = 0;

        const flushText = (endIdx) => {
            if (endIdx > textStart) {
                segments.push({ type: 'text', value: str.slice(textStart, endIdx) });
            }
        };

        while (cursor < str.length) {
            const ch = str[cursor];

            if (ch === '\\' && !isEscaped(str, cursor)) {
                const next = str[cursor + 1];
                if (next === '(' || next === '[') {
                    const closeToken = next === '(' ? '\\)' : '\\]';
                    const closeIdx = findClosingToken(str, cursor + 2, closeToken);
                    if (closeIdx !== -1) {
                        flushText(cursor);
                        segments.push({
                            type: 'math',
                            value: str.slice(cursor, closeIdx + closeToken.length),
                            display: next === '['
                        });
                        cursor = closeIdx + closeToken.length;
                        textStart = cursor;
                        continue;
                    }
                }
                cursor += 2;
                continue;
            }

            if (ch === '$' && !isEscaped(str, cursor)) {
                if (str[cursor + 1] === '$') {
                    const closeIdx = findClosingToken(str, cursor + 2, '$$');
                    if (closeIdx !== -1) {
                        flushText(cursor);
                        segments.push({
                            type: 'math',
                            value: str.slice(cursor, closeIdx + 2),
                            display: true
                        });
                        cursor = closeIdx + 2;
                        textStart = cursor;
                        continue;
                    }
                    cursor += 2;
                    continue;
                } else {
                    const closeIdx = findClosingInlineDollar(str, cursor + 1);
                    if (closeIdx !== -1 && closeIdx > cursor + 1) {
                        flushText(cursor);
                        segments.push({
                            type: 'math',
                            value: str.slice(cursor, closeIdx + 1),
                            display: false
                        });
                        cursor = closeIdx + 1;
                        textStart = cursor;
                        continue;
                    }
                }
            }

            cursor++;
        }

        flushText(str.length);
        return segments;
    }

    /**
     * Converts legacy escaped newlines ONLY outside LaTeX math segments
     * and never corrupts \ne, \neq, \neg, \notin, \nu or Unicode pseudocode symbols.
     */
    function expandLegacyNewlinesInPlainText(str) {
        if (!str) return '';
        let out = '';
        for (let i = 0; i < str.length; i++) {
            if (str[i] === '\\' && (i === 0 || str[i - 1] !== '\\')) {
                if (str.slice(i, i + 4) === '\\r\\n') {
                    out += '\n';
                    i += 3;
                    continue;
                }
                if (str[i + 1] === 'n') {
                    const after = str[i + 2];
                    // Only treat literal \n as a newline when NOT starting a word/LaTeX command
                    if (!after || !/[a-zA-Z]/.test(after)) {
                        out += '\n';
                        i += 1;
                        continue;
                    }
                }
            }
            out += str[i];
        }
        return out;
    }

    function normalizeDisplayText(rawText) {
        if (rawText === null || rawText === undefined) return '';
        const str = String(rawText);
        if (!str) return '';

        const segments = splitMathSegments(str);
        if (segments.length === 0) return '';

        let out = '';
        for (let i = 0; i < segments.length; i++) {
            const seg = segments[i];
            if (seg.type === 'text') {
                out += expandLegacyNewlinesInPlainText(seg.value);
            } else {
                // Ensure display math blocks ($$...$$ or \[...\]) are not glued to adjacent text
                if (seg.display) {
                    if (out.length > 0 && !/[\s\n]$/.test(out)) {
                        out += '\n\n';
                    }
                    out += seg.value;
                    const nextSeg = segments[i + 1];
                    if (nextSeg && nextSeg.value && !/^[\s\n]/.test(nextSeg.value)) {
                        out += '\n\n';
                    }
                } else {
                    out += seg.value;
                }
            }
        }
        return out;
    }

    /**
     * Normalizes code text without touching pseudocode symbols (←, ≤, ≥, ≠)
     * and without corrupting C++ escape sequences like "\n" or '\n'.
     */
    function normalizeCodeText(rawCode) {
        if (rawCode === null || rawCode === undefined) return '';
        const str = String(rawCode);
        if (!str) return '';

        // If the code already has real newlines, do not mangle escaped literals like "\n"
        if (str.includes('\n')) {
            return str;
        }

        if (!str.includes('\\r\\n') && !str.includes('\\n') && !str.includes('\\t')) {
            return str;
        }

        // Single-line legacy code string: expand unquoted \r\n, \n, \t while preserving quoted literals
        let out = '';
        let inSingle = false;
        let inDouble = false;

        for (let i = 0; i < str.length; i++) {
            const ch = str[i];

            if (ch === "'" && !inDouble && !isEscaped(str, i)) {
                inSingle = !inSingle;
                out += ch;
                continue;
            }
            if (ch === '"' && !inSingle && !isEscaped(str, i)) {
                inDouble = !inDouble;
                out += ch;
                continue;
            }

            if (!inSingle && !inDouble && ch === '\\') {
                if (str.slice(i, i + 4) === '\\r\\n') {
                    out += '\n';
                    i += 3;
                    continue;
                }
                if (str[i + 1] === 'n') {
                    out += '\n';
                    i += 1;
                    continue;
                }
                if (str[i + 1] === 't') {
                    out += '    ';
                    i += 1;
                    continue;
                }
            }

            out += ch;
        }

        return out;
    }

    function isPseudocode(code, subcategory) {
        if (String(subcategory || '').trim().toLowerCase() === 'pseudocod') return true;
        if (!code) return false;
        const s = String(code);
        return /←|<-|\b(?:citește|citeste|scrie|execută|executa|sfârșit|sfarsit)\b|cât\s+timp|cat\s+timp|\bdacă\b|\bdaca\b|\bpentru\b.*\bexecut/i.test(s);
    }

    function formatPlainChunkWithBackticks(text) {
        if (!text) return '';
        const re = /`([^`\n]+)`/g;
        let out = '';
        let lastIdx = 0;
        let match;
        while ((match = re.exec(text)) !== null) {
            if (match.index > lastIdx) {
                out += escapeHtml(text.slice(lastIdx, match.index));
            }
            out += `<code class="inline-code">${escapeHtml(match[1])}</code>`;
            lastIdx = re.lastIndex;
        }
        if (lastIdx < text.length) {
            out += escapeHtml(text.slice(lastIdx));
        }
        return out;
    }

    function renderRichTextHtml(rawText) {
        const normalized = normalizeDisplayText(rawText);
        if (!normalized) return '';
        const segments = splitMathSegments(normalized);
        return segments.map(seg => {
            if (seg.type === 'math') {
                // Escape <, >, & inside math so HTML parser doesn't eat e.g. $i < n$,
                // while leaving $, \, braces, etc. intact for KaTeX auto-render.
                return escapeHtmlPreserveQuotes(seg.value);
            }
            return formatPlainChunkWithBackticks(seg.value);
        }).join('');
    }

    function renderCodeBlockHtml(rawCode, opts) {
        const options = opts || {};
        const cleanCode = normalizeCodeText(rawCode);
        if (!cleanCode) return '';

        const pseudo = isPseudocode(cleanCode, options.subcategory);
        let codeHtml = escapeHtml(cleanCode);
        if (options.highlightBlanks) {
            codeHtml = codeHtml.replace(/_{4,}/g, '<span class="code-blank">________</span>');
        }

        const langClass = pseudo ? 'language-none' : 'language-cpp';
        const extraPre = options.preClass ? ' ' + options.preClass : '';
        const extraCode = options.codeClass ? ' ' + options.codeClass : '';

        return `<pre class="${langClass}${extraPre}" style="background:transparent; margin:0; padding:0;"><code class="${langClass}${extraCode}">${codeHtml}</code></pre>`;
    }

    function isCodeOption(optText, qType) {
        if (optText === null || optText === undefined) return false;
        const s = String(optText).trim();
        if (!s) return false;

        // Guard against KaTeX expressions/matrices (which often contain ';', '$', or '\begin{')
        if (s.includes('$') || /\\begin\{|\\\(|\\\[/.test(s)) {
            return false;
        }

        if (s.includes('\n')) return true;

        // Clear statement/operator syntax (C++ / pseudocode)
        if (/[;{}]|<<|>>|←|->|==|!=|<=|>=|&&|\|\||\+\+|--|\+=|-=|\*=|\/=|%=/.test(s)) {
            return true;
        }

        const hasDiacritics = /[ăâîșțĂÂÎȘȚ]/.test(s);
        if (hasDiacritics) return false;

        // C++ keywords / standard functions (only when no Romanian prose diacritics)
        if (/\b(?:for|while|if|else|return|int|long|char|bool|void|double|float|struct|cout|cin|endl|printf|scanf|strlen|strcpy|strncpy|strcmp|strcat|strchr|strstr|strtok|ifstream|ofstream|sizeof|nullptr)\b/.test(s)) {
            return true;
        }

        // Pure short C++ expressions: comparisons/assignments (e.g. i < j, x > 0), indexing (v[i]), member/call (f.close(), p(n))
        if (/^[a-zA-Z_]\w*\s*\[[^\]]+\](\s*\[[^\]]+\])?$/.test(s)) return true;
        if (/^[a-zA-Z_]\w*\.[a-zA-Z_]\w*\s*(?:\([^)]*\))?$/.test(s)) return true;
        if (/^[a-zA-Z_]\w*\s*\([^)]*\)$/.test(s) && !/^O\(/.test(s)) return true;
        if (/^[a-zA-Z0-9_\[\].()\s+\-*/%<>!=&|^']+$/.test(s) && /[a-zA-Z_]/.test(s) && /[<>%=]/.test(s)) {
            return true;
        }

        return false;
    }

    function renderOptionHtml(optText, qType, subcategory) {
        if (optText === null || optText === undefined) return '';
        if (isCodeOption(optText, qType)) {
            const clean = normalizeCodeText(optText);
            const pseudo = isPseudocode(clean, subcategory);
            const langClass = pseudo ? 'language-none' : 'language-cpp';
            if (clean.includes('\n') || clean.length > 55) {
                return `<pre class="option-code-pre ${langClass}"><code class="${langClass}">${escapeHtml(clean)}</code></pre>`;
            }
            return `<code class="option-code-inline ${langClass}">${escapeHtml(clean)}</code>`;
        }
        return renderRichTextHtml(optText);
    }

    function enhanceContainer(container) {
        if (!container || typeof window === 'undefined') return;

        // 1. KaTeX math rendering
        if (typeof window.renderMath === 'function') {
            window.renderMath(container);
        } else if (typeof window.renderMathInElement === 'function') {
            try {
                window.renderMathInElement(container, {
                    delimiters: [
                        { left: '$$', right: '$$', display: true },
                        { left: '$', right: '$', display: false },
                        { left: '\\(', right: '\\)', display: false },
                        { left: '\\[', right: '\\]', display: true }
                    ],
                    output: 'html',
                    throwOnError: false,
                    ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'annotation'],
                    ignoredClasses: ['katex', 'no-math']
                });
            } catch (e) {
                console.warn('KaTeX rendering error:', e);
            }
        }

        // 2. Prism syntax highlighting on C++ code blocks/options
        if (window.Prism && typeof window.Prism.highlightElement === 'function') {
            const codeNodes = container.querySelectorAll('code.language-cpp:not([data-prism-done])');
            codeNodes.forEach(el => {
                el.dataset.prismDone = '1';
                try {
                    window.Prism.highlightElement(el);
                } catch (e) {
                    console.warn('Prism highlight error:', e);
                }
            });
        }
    }

    return {
        escapeHtml,
        splitMathSegments,
        normalizeDisplayText,
        normalizeCodeText,
        isPseudocode,
        renderRichTextHtml,
        renderCodeBlockHtml,
        isCodeOption,
        renderOptionHtml,
        enhanceContainer
    };
}));
