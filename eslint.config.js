// ESLint settings (npx eslint .): the recommended rules of ESLint, which catch real mistakes
// (unused or undefined variables, unreachable code…). Formatting is not checked here.
// Run by the "Tests" workflow on every push.
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  // Third-party code and generated files are not ours to lint.
  { ignores: ['app/src/main/assets/www/vendor/**', 'build/**', 'app/build/**', 'node_modules/**'] },
  js.configs.recommended,
  {
    // The interface: plain scripts loaded by index.html, sharing the page's globals.
    files: ['app/src/main/assets/www/*.js', 'web/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: {
        ...globals.browser,
        module: 'readonly', // model.js, parse.js and i18n.js also export for Node (tests)
        L: 'readonly', // Leaflet (map), loaded when the Stations map is first opened
        Tesseract: 'readonly', // OCR engine, loaded at the first receipt scan
        Android: 'readonly', // bridge of the Android app (MainActivity.java), absent in a browser
        I18N: 'readonly', // i18n.js
        KonsoModel: 'readonly', // model.js
        TicketParse: 'readonly', // parse.js
      },
    },
    rules: {
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
      // An empty catch means "if the browser refuses (private mode, old WebView), carry on".
      'no-empty': ['error', { allowEmptyCatch: true }],
      // app.js has its own status() (snackbar), unrelated to the old window.status.
      'no-redeclare': ['error', { builtinGlobals: false }],
    },
  },
  {
    // The service worker of the web version; build-web.js replaces __FILES__ with the list of files.
    files: ['web/sw.js'],
    languageOptions: { globals: { ...globals.serviceworker, __FILES__: 'readonly' } },
  },
  {
    // Tools, tests and this file: Node scripts.
    files: ['tools/**/*.js', 'test/**/*.js', 'eslint.config.js'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } },
    rules: {
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
    },
  },
  {
    // Browser tests: the code inside page.evaluate() runs in the app's page, with its own globals
    // (S, tx, showTab…), which ESLint cannot know.
    files: ['tools/smoke-test.js', 'tools/screenshots.js', 'tools/ocr-test.js'],
    rules: { 'no-undef': 'off' },
  },
];
