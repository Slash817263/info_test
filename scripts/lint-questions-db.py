#!/usr/bin/env python3
"""
AcaDE-QUIZ Permanent Database Linter
Read-only audit of live Supabase `questions` and coverage tables.
"""
import argparse
import collections
import concurrent.futures
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

CANONICAL_TAXONOMY = {
    "Fundamente": [
        "Operatori si expresii",
        "Structuri de control",
        "Complexitati",
        "Pseudocod",
    ],
    "Organizarea Datelor": [
        "Vectori",
        "Matrice",
        "Siruri de caractere",
        "Structuri de date (struct)",
    ],
    "Subprograme": [
        "Transmitere prin valoare",
        "Transmitere prin referinta",
        "Recursivitate",
    ],
    "Backtracking": [
        "Teorie si aplicare practica",
    ],
    "Grafuri si Arbori": [
        "Grafuri orientate",
        "Grafuri neorientate",
        "Arbori",
    ],
}

DIAC = set('ăâîșțĂÂÎȘȚ')
CEDILLA = set('şţŞŢ')
ROMANIAN_VERBS_RE = re.compile(
    r'\b(urmatoarea|urmatorul|afiseaza|secventa|citeste|precizati|indicati|identificati|determinati)\b',
    re.I,
)
RAW_LATEX_RE = re.compile(
    r'(\\begin\{(?:matrix|pmatrix|bmatrix)\}|\\frac\{|\\sqrt\{|\\neq(?![a-zA-Z])|\\leq(?![a-zA-Z])|\\geq(?![a-zA-Z])|\\cdot(?![a-zA-Z])|\\sum_|\\prod_|\\infty(?![a-zA-Z])|\\times(?![a-zA-Z]))'
)
CODE_REF_RE = re.compile(
    r'\b(secvența\s+alăturată|codul\s+de\s+mai\s+jos|programul\s+alăturat|algoritmul\s+alăturat)\b',
    re.I,
)
IMAGE_REF_RE = re.compile(
    r'\b(graful\s+alăturat|figura\s+alăturată|desenul\s+alăturat|imaginea\s+alăturată)\b',
    re.I,
)
HINT_SPOILER_RE = re.compile(
    r'(răspunsul\s+(?:corect\s+)?(?:este|va\s+fi)|varianta\s+corectă|rezultatul\s+(?:final\s+)?este\s+["\'\-\d$`]|valoarea\s+finală\s+este\s+["\'\-\d$`]|opțiunea\s+[A-F]\b|varianta\s+[A-F]\b|deci\s+răspunsul)',
    re.I,
)


def load_env():
    env = dict(os.environ)
    env_path = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '.env'))
    if os.path.exists(env_path):
        with open(env_path, encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if '=' in line and not line.startswith('#'):
                    k, v = line.split('=', 1)
                    env[k.strip()] = v.strip().strip('"').strip("'")
    return env


def fetch_all(base, key, path_query, allow_missing=False):
    rows = []
    offset = 0
    sep = '&' if '?' in path_query else '?'
    while True:
        url = f"{base}/rest/v1/{path_query}"
        req = urllib.request.Request(
            url,
            headers={
                'apikey': key,
                'Authorization': f'Bearer {key}',
                'Range': f'{offset}-{offset + 999}',
                'Range-Unit': 'items',
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                chunk = json.loads(resp.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            body = e.read().decode('utf-8', errors='replace')
            if allow_missing and e.code in (400, 404):
                return None
            raise RuntimeError(f"HTTP {e.code} fetching {path_query}: {body}")
        if not chunk:
            break
        rows.extend(chunk)
        if len(chunk) < 1000:
            break
        offset += 1000
    return rows


def extract_image_urls(image_val):
    if not image_val:
        return []
    raw = str(image_val).strip()
    if not raw:
        return []
    if raw.startswith('['):
        try:
            arr = json.loads(raw)
            if isinstance(arr, list):
                return [str(u).strip() for u in arr if str(u).strip().startswith(('http://', 'https://'))]
        except Exception:
            pass
    if raw.startswith(('http://', 'https://')):
        return [raw]
    return []


def check_url_status(url):
    for method in ('HEAD', 'GET'):
        req = urllib.request.Request(url, method=method, headers={'User-Agent': 'AcaDE-QUIZ-Linter/1.0'})
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return url, resp.status, None
        except urllib.error.HTTPError as e:
            if method == 'HEAD' and e.code in (403, 405, 501):
                continue
            return url, e.code, str(e)
        except Exception as e:
            return url, 0, str(e)
    return url, 0, 'HEAD/GET failed'


def strip_backticks_and_escaped_dollars(s):
    # Remove backtick inline code first
    no_bt = re.sub(r'`[^`]*`', ' ', s)
    # Remove escaped \$
    return no_bt.replace('\\$', ' ')


def has_unbalanced_math(s):
    clean = strip_backticks_and_escaped_dollars(s)
    # Check $$ pairs first
    display_count = len(re.findall(r'\$\$', clean))
    if display_count % 2 != 0:
        return True
    clean_no_display = re.sub(r'\$\$[\s\S]*?\$\$', ' ', clean)
    inline_count = clean_no_display.count('$')
    return (inline_count % 2) != 0


def find_raw_latex_outside_math(s):
    clean = strip_backticks_and_escaped_dollars(s)
    outside = re.sub(r'\$\$[\s\S]*?\$\$|\$[^$\n]+\$', ' ', clean)
    return bool(RAW_LATEX_RE.search(outside))


def has_glued_display_math(s):
    # Walk $$ delimiters accurately: open $$ preceded by non-whitespace, or close $$ followed by non-whitespace
    idx = 0
    in_display = False
    while True:
        pos = s.find('$$', idx)
        if pos == -1:
            break
        if not in_display:
            if pos > 0 and not s[pos - 1].isspace():
                return True
            in_display = True
        else:
            after = pos + 2
            if after < len(s) and not s[after].isspace():
                return True
            in_display = False
        idx = pos + 2
    return False


def is_multistatement_code(s):
    return (';' in s and ('=' in s or '(' in s)) or ('{' in s and '}' in s) or '←' in s or '\n' in s


def lint_database(expected_bac=85, skip_images=False):
    env = load_env()
    base = env.get('SUPABASE_URL')
    key = env.get('SUPABASE_SERVICE_KEY') or env.get('SUPABASE_KEY')
    if not base or not key:
        raise RuntimeError('Missing SUPABASE_URL or SUPABASE_SERVICE_KEY in environment / .env')

    qs = fetch_all(base, key, 'questions?select=*&order=id.asc')
    legacy_cov = fetch_all(base, key, "results?test_type=eq.category_coverage&select=id,total_points&order=id.asc") or []
    norm_cov = fetch_all(base, key, "student_practice_progress?select=id,total_points&order=id.asc", allow_missing=True)

    failures = []
    sub_counts = collections.defaultdict(lambda: {'easy': 0, 'medium': 0, 'hard': 0})
    bac_count = 0

    image_url_to_qids = collections.defaultdict(list)
    dup_opts = []
    bad_opts = []
    cedillas = []
    unbalanced_math = []
    raw_latex = []
    glued_math = []
    lit_newlines = []
    missing_diacritics = []
    pascal_or_ascii_arrow = []
    bad_exam_spacing = []
    missing_code = []
    missing_image_ref = []
    bad_hint_length = []
    hint_spoilers = []
    hint_markdown = []
    hint_unbalanced_bt = []
    hint_missing_diac = []
    non_bmatrix = []
    unbalanced_quotes = []
    space_before_punct = []
    double_spaces_prose = []
    bad_code_format = []
    text_markdown_bold = []

    for q in qs:
        qid = q['id']
        cat = q.get('category')
        sub = q.get('subcategory')
        diff = q.get('difficulty')
        exam_type = q.get('exam_type') or ''
        txt = q.get('text') or ''
        code = q.get('code') or ''
        hint = (q.get('hint') or '').strip()
        opts = q.get('options_json')
        if isinstance(opts, str):
            try:
                opts = json.loads(opts)
            except Exception:
                opts = []
        if not isinstance(opts, list):
            opts = []

        # 1. Taxonomy & Difficulty
        if cat not in CANONICAL_TAXONOMY or sub not in CANONICAL_TAXONOMY[cat]:
            failures.append(f"Taxonomy violation on #{qid}: {cat} > {sub}")
        if diff not in ('easy', 'medium', 'hard'):
            failures.append(f"Invalid difficulty on #{qid}: {diff}")
        else:
            sub_counts[(cat, sub)][diff] += 1

        # 2. BAC count & exam_type canonical spacing
        if 'BAC' in exam_type:
            bac_count += 1
        if ', ' in exam_type or ' ,' in exam_type:
            bad_exam_spacing.append(qid)

        # 3. Options & answer key integrity
        cidx = q.get('correct_index')
        stripped_opts = [str(o).strip() for o in opts]
        if len(opts) < 2 or any(not so for so in stripped_opts) or not isinstance(cidx, int) or not (0 <= cidx < len(opts)):
            bad_opts.append(qid)
        elif len(set(stripped_opts)) != len(stripped_opts):
            dup_opts.append(qid)

        # 4. Collect image URLs
        urls = extract_image_urls(q.get('image_url'))
        for u in urls:
            image_url_to_qids[u].append(qid)

        # 5. Missing code or missing image figure references
        if CODE_REF_RE.search(txt) and not code.strip() and not urls:
            # Allow if options carry multi-statement code, or text contains an inline matrix / code snippet / indented block
            opts_have_code = any(is_multistatement_code(str(o)) for o in opts)
            text_has_block = ('\n' in txt and (';' in txt or '←' in txt or 'cout' in txt or 'pentru' in txt))
            if not opts_have_code and not text_has_block:
                missing_code.append(qid)

        if IMAGE_REF_RE.search(txt) and not urls and not code.strip():
            # Allow if text already embeds an adjacency matrix, vector, edge list (1,2), or LaTeX matrix
            has_inline_repr = (
                'begin{' in txt
                or re.search(r'\(\s*\d+\s*,\s*\d+\s*\)', txt)
                or re.search(r'(?m)^[01](?:\s+[01]){2,}\s*$', txt)
                or re.search(r'(?m)^\d+(?:\s+\d+){2,}\s*$', txt)
            )
            if not has_inline_repr:
                missing_image_ref.append(qid)

        # 6. Cedillas, LaTeX, glued $$, literal \n, diacritics, Pascal/ASCII
        all_fields = [txt, code, hint] + [str(o) for o in opts]
        if any(any(c in CEDILLA for c in fv) for fv in all_fields):
            cedillas.append(qid)

        for fv in [txt, hint] + [str(o) for o in opts]:
            if has_unbalanced_math(fv):
                unbalanced_math.append(qid)
                break
        for fv in [txt, hint] + [str(o) for o in opts]:
            if find_raw_latex_outside_math(fv):
                raw_latex.append(qid)
                break

        if has_glued_display_math(txt):
            glued_math.append(qid)

        clean_code = re.sub(r'"(?:[^"\\]|\\.)*"|\'(?:[^\'\\]|\\.)*\'', ' ', code)
        if '\\n' in clean_code and '\n' not in code:
            lit_newlines.append(qid)
        else:
            clean_t = re.sub(r'\$\$[\s\S]*?\$\$|\$[^$\n]+\$|`[^`]*`|"(?:[^"\\]|\\.)*"|\'(?:[^\'\\]|\\.)*\'', ' ', txt)
            if re.search(r'(?<!\\)\\n', clean_t):
                lit_newlines.append(qid)

        if '<-' in code or ':=' in code or any(':=' in str(o) for o in opts):
            pascal_or_ascii_arrow.append(qid)

        if len(txt) > 25 and not any(c in DIAC for c in txt) and ROMANIAN_VERBS_RE.search(txt):
            missing_diacritics.append(qid)

        # 7. Normalized Hint Guardrails
        if len(hint) < 40 or len(hint) > 230 or '\n' in hint:
            bad_hint_length.append(qid)
        if HINT_SPOILER_RE.search(hint):
            hint_spoilers.append(qid)
        if '**' in re.sub(r'`[^`]*`', ' ', hint):
            hint_markdown.append(qid)
        if hint.count('`') % 2 != 0:
            hint_unbalanced_bt.append(qid)
        if len(hint) > 25 and not any(c in DIAC for c in hint):
            hint_missing_diac.append(qid)

        # 8. Quality v2 Guardrails (bmatrix, quotes, spacing, code formatting, markdown bold)
        all_field_strs = [txt, hint] + [str(o) for o in opts]
        if any(re.search(r'\\begin\{(?:matrix|pmatrix)\}', fv) for fv in all_field_strs):
            non_bmatrix.append(qid)

        prose_txt = re.sub(
            r'\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|(?<!\\)\$[^$\n]+(?<!\\)\$|`[^`]*`',
            'X',
            txt,
        )
        if prose_txt.count('„') != prose_txt.count('”') or '“' in prose_txt:
            unbalanced_quotes.append(qid)
        if re.search(r'([^\s(\[{<]) +([?!,;])(?=\s|$)', prose_txt) or re.search(r'([a-zăâîșțĂÂÎȘȚ0-9)\]\u201d`]) +:(?=\s|$)', prose_txt):
            space_before_punct.append(qid)
        for line in prose_txt.split('\n'):
            stripped_lead = line.lstrip(' ')
            if '  ' in stripped_lead:
                double_spaces_prose.append(qid)
                break
        if re.search(r'\*\*[^*\n]+\*\*', prose_txt):
            text_markdown_bold.append(qid)

        if code:
            if '\t' in code or '\r' in code or re.search(r'[\u2018\u2019\u201c\u201d\u201e]', code):
                bad_code_format.append(qid)
            elif '\n' not in code and code.count(';') >= 3:
                bad_code_format.append(qid)

    # 9. Real KaTeX Engine Parse Check across all 1,559 questions (throwOnError: true)
    katex_parse_errors = []
    root_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
    katex_script = """
const fs = require('fs');
const path = require('path');
const katex = require(path.resolve(process.argv[1], 'public/assets/vendor/katex/katex.min.js'));
const renderer = require(path.resolve(process.argv[1], 'public/assets/js/content-renderer.js'));
const qs = JSON.parse(fs.readFileSync(0, 'utf8'));
const errs = [];
function chk(id, field, raw) {
  if (!raw) return;
  const segs = renderer.splitMathSegments(renderer.normalizeDisplayText(raw));
  for (const seg of segs) {
    if (seg.type !== 'math') continue;
    let expr = seg.value, dm = false;
    if (expr.startsWith('$$') && expr.endsWith('$$')) { expr = expr.slice(2, -2); dm = true; }
    else if (expr.startsWith('$') && expr.endsWith('$')) { expr = expr.slice(1, -1); }
    else if (expr.startsWith('\\\\[') && expr.endsWith('\\\\]')) { expr = expr.slice(2, -2); dm = true; }
    else if (expr.startsWith('\\\\(') && expr.endsWith('\\\\)')) { expr = expr.slice(2, -2); }
    try { katex.renderToString(expr, { displayMode: dm, throwOnError: true, strict: false }); }
    catch (e) { errs.push(`#${id}(${field}): ${e.message}`); }
  }
}
for (const q of qs) {
  chk(q.id, 'text', q.text);
  chk(q.id, 'hint', q.hint);
  const opts = Array.isArray(q.options_json) ? q.options_json : [];
  opts.forEach((o, i) => chk(q.id, `opt[${i}]`, String(o || '')));
}
console.log(JSON.stringify(errs));
"""
    proc = subprocess.run(
        ['node', '-e', katex_script, root_dir],
        input=json.dumps(qs, ensure_ascii=False).encode('utf-8'),
        capture_output=True,
        timeout=30,
    )
    if proc.returncode != 0:
        failures.append(f"KaTeX validator runner failed: {proc.stderr.decode('utf-8', errors='replace')}")
    else:
        katex_parse_errors = json.loads(proc.stdout.decode('utf-8'))

    # Check BAC exact count
    if bac_count != expected_bac:
        failures.append(f"BAC count {bac_count} != expected {expected_bac}")

    # Compute global real-difficulty totals (no forced per-subcategory 25/50/25 quota)
    diff_totals = {
        'easy': sum(cnt['easy'] for cnt in sub_counts.values()),
        'medium': sum(cnt['medium'] for cnt in sub_counts.values()),
        'hard': sum(cnt['hard'] for cnt in sub_counts.values()),
    }

    # Check image HTTP 200 status
    broken_images = []
    if not skip_images and image_url_to_qids:
        with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
            for url, status, err in pool.map(check_url_status, sorted(image_url_to_qids.keys())):
                if status != 200:
                    broken_images.append({'url': url, 'status': status, 'qids': image_url_to_qids[url], 'error': err})

    # Check coverage total_points consistency
    bad_cov_legacy = [r['id'] for r in legacy_cov if r.get('total_points') != len(qs)]
    bad_cov_norm = [r['id'] for r in (norm_cov or []) if r.get('total_points') != len(qs)]

    named_checks = [
        ('Duplicate options', dup_opts),
        ('Invalid options / correct_index', bad_opts),
        ('Missing code reference', missing_code),
        ('Missing image reference', missing_image_ref),
        ('Broken image URLs (HTTP != 200)', [f"#{b['qids']} ({b['status']})" for b in broken_images]),
        ('Legacy cedillas (ş/ţ)', cedillas),
        ('Unbalanced $ / $$ math delimiters', unbalanced_math),
        ('Raw LaTeX outside math delimiters', raw_latex),
        ('Glued $$...$$ display math blocks', glued_math),
        ('Literal \\n remaining', lit_newlines),
        ('Missing Romanian diacritics', missing_diacritics),
        ('Pascal := or ASCII <- artifacts', pascal_or_ascii_arrow),
        ('Non-canonical exam_type spacing', bad_exam_spacing),
        ('Hint length outside [40, 230] or multiline', bad_hint_length),
        ('Hint spoiler phrase detected', hint_spoilers),
        ('Hint markdown bold (**) detected', hint_markdown),
        ('Hint unbalanced backticks', hint_unbalanced_bt),
        ('Hint missing Romanian diacritics', hint_missing_diac),
        ('Legacy category_coverage total_points mismatch', bad_cov_legacy),
        ('Normalized student_practice_progress total_points mismatch', bad_cov_norm),
        ('Non-bmatrix LaTeX matrix (use \\begin{bmatrix})', non_bmatrix),
        ('Unbalanced or English curly quotes in prose', unbalanced_quotes),
        ('Space before punctuation in prose', space_before_punct),
        ('Double spaces in prose', double_spaces_prose),
        ('Raw **bold** markdown in prose', text_markdown_bold),
        ('Bad code formatting (tabs/CR/curly/1-line crammed)', bad_code_format),
        ('KaTeX strict parse errors', katex_parse_errors),
    ]
    for label, items in named_checks:
        if items:
            failures.append(f"{label}: {items[:15]} (total {len(items)})")

    return {
        'total_questions': len(qs),
        'bac_count': bac_count,
        'subcategories': len(sub_counts),
        'difficulty_totals': diff_totals,
        'unique_image_urls': len(image_url_to_qids),
        'broken_images': len(broken_images),
        'failures': failures,
        'passed': len(failures) == 0,
    }


def main():
    parser = argparse.ArgumentParser(description='Lint live Supabase AcaDE-QUIZ questions database.')
    parser.add_argument('--skip-images', action='store_true', help='Skip live HTTP 200 checks on image URLs')
    parser.add_argument('--expected-bac', type=int, default=85, help='Expected number of BAC questions (default: 85)')
    parser.add_argument('--json', action='store_true', help='Print JSON summary')
    args = parser.parse_args()

    summary = lint_database(expected_bac=args.expected_bac, skip_images=args.skip_images)
    if args.json:
        print(json.dumps(summary, ensure_ascii=False, indent=2))
    else:
        dt = summary['difficulty_totals']
        print(
            f"DB Lint Summary: questions={summary['total_questions']} | BAC={summary['bac_count']} | "
            f"subcategories={summary['subcategories']} | diff(E={dt['easy']}/M={dt['medium']}/H={dt['hard']}) | "
            f"images_checked={summary['unique_image_urls'] if not args.skip_images else 'skipped'} "
            f"(broken={summary['broken_images']})"
        )
        if summary['failures']:
            print("LINT FAILURES:")
            for f in summary['failures']:
                print(f"  - {f}")
        else:
            print("ALL DB LINT CHECKS PASSED 100%!")

    sys.exit(0 if summary['passed'] else 1)


if __name__ == '__main__':
    main()
