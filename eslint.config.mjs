const browserGlobals = {
  window: "readonly",
  document: "readonly",
  localStorage: "readonly",
  sessionStorage: "readonly",
  console: "readonly",
  setTimeout: "readonly",
  clearTimeout: "readonly",
  setInterval: "readonly",
  clearInterval: "readonly",
  fetch: "readonly",
  AbortController: "readonly",
  navigator: "readonly",
  location: "readonly",
  alert: "readonly",
  confirm: "readonly",
  prompt: "readonly",
  Event: "readonly",
  CustomEvent: "readonly",
  Image: "readonly",
  FormData: "readonly",
  FileReader: "readonly",
  Blob: "readonly",
  DOMParser: "readonly",
  Headers: "readonly",
  Request: "readonly",
  Response: "readonly",
  URL: "readonly",
  URLSearchParams: "readonly",
  MutationObserver: "readonly",
  IntersectionObserver: "readonly",
  crypto: "readonly",
  performance: "readonly",
  requestAnimationFrame: "readonly",
  cancelAnimationFrame: "readonly",
  history: "readonly",
  Prism: "readonly",
  confetti: "readonly",
  renderMathInElement: "readonly",
  katex: "readonly",
  CodeMirror: "readonly"
};

const nodeGlobals = {
  require: "readonly",
  module: "readonly",
  exports: "readonly",
  __dirname: "readonly",
  __filename: "readonly",
  process: "readonly",
  Buffer: "readonly",
  console: "readonly",
  fetch: "readonly",
  Headers: "readonly",
  Request: "readonly",
  Response: "readonly",
  URL: "readonly",
  URLSearchParams: "readonly",
  setTimeout: "readonly",
  clearTimeout: "readonly",
  setInterval: "readonly",
  clearInterval: "readonly",
  AbortController: "readonly",
  TextEncoder: "readonly",
  TextDecoder: "readonly",
  crypto: "readonly",
  global: "readonly",
  globalThis: "readonly"
};

const baseRules = {
  "no-undef": "error",
  "no-dupe-keys": "error",
  "no-dupe-args": "error",
  "no-duplicate-case": "error",
  "no-unreachable": "error",
  "no-constant-condition": ["warn", { checkLoops: false }],
  "no-debugger": "error",
  "valid-typeof": "error"
};

export default [
  {
    ignores: [
      "node_modules/**",
      ".netlify/**",
      "archive/**",
      "scratch/**",
      "scripts/**",
      "public/assets/vendor/**",
      "public/service-worker.js"
    ]
  },
  // 1. Student ES Modules
  {
    files: ["public/assets/js/*.js"],
    ignores: ["public/assets/js/admin.js", "public/assets/js/content-renderer.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: browserGlobals
    },
    rules: baseRules
  },
  // 2. Shared UMD content renderer
  {
    files: ["public/assets/js/content-renderer.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "script",
      globals: {
        ...browserGlobals,
        module: "readonly",
        globalThis: "readonly"
      }
    },
    rules: baseRules
  },
  // 3. Netlify Serverless Functions (CommonJS)
  {
    files: ["netlify/functions/**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "commonjs",
      globals: nodeGlobals
    },
    rules: baseRules
  },
  // 4. Netlify Edge Functions (Deno / ESM)
  {
    files: ["netlify/edge-functions/**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {
        ...nodeGlobals,
        Netlify: "readonly",
        Deno: "readonly",
        atob: "readonly",
        btoa: "readonly"
      }
    },
    rules: baseRules
  }
];
