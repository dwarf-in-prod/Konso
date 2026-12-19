#!/usr/bin/env node
/*
 * Konso — checks the project rules that a machine can check (node tools/check.js).
 *
 * Why: a rule written only in CLAUDE.md can be forgotten, by a person or by a coding agent; a check
 * that fails cannot. So each time a mistake is corrected, the correction should become a check here
 * (or a test in test/), rather than one more sentence in CLAUDE.md. Run by the "Tests" workflow on
 * every push, and before every git push made by Claude Code (.claude/settings.json).
 *
 * Each check is a small function below, listed in CHECKS. It calls fail(file, message) for each
 * problem it finds. The script prints every problem, then exits with 1 if there is any.
 * No dependencies: only Node's own modules.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const WWW = 'app/src/main/assets/www';
const LANG_COUNT = 10;
const CHANGELOG_MAX = 500; // characters, limit of F-Droid and of the stores
const LINE_MAX = 150; // characters, for the code files of the interface

const problems = [];

// Record a problem: the file it is in (relative to the project root) and what is wrong.
function fail(file, message) {
  problems.push(file + ': ' + message);
}

// Read a file of the project as text (path relative to the project root).
function read(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

// Line number (from 1) of a character position in a text, to point at the right place.
function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

// ================================================================================================
// Texts (i18n.js)
// ================================================================================================

// The texts of the interface, loaded the way the tests load them (module.exports in Node).
const I18N = require(path.join(ROOT, WWW, 'i18n.js'));

// The {name} placeholders of a text, sorted, to compare a translation with the French text.
function placeholders(text) {
  return (String(text).match(/\{[a-z_]+\}/g) || []).sort().join(' ');
}

// Every language has exactly the keys of French (the reference), with the same placeholders:
// a missing text would silently show the French one, a missing {du} would hide the unit.
function checkTranslations() {
  const file = WWW + '/i18n.js';
  const langs = I18N.LANGS.map(l => l[0]);
  if (langs.length !== LANG_COUNT) fail(file, `LANGS has ${langs.length} languages, ${LANG_COUNT} expected`);
  const fr = I18N.D.fr;
  for (const lang of langs) {
    const d = I18N.D[lang];
    if (!d) {
      fail(file, `no texts for language "${lang}"`);
      continue;
    }
    for (const key of Object.keys(fr)) {
      if (!(key in d)) fail(file, `"${key}" is missing in ${lang}`);
      else if (placeholders(d[key]) !== placeholders(fr[key])) {
        fail(file, `"${key}" in ${lang} has placeholders [${placeholders(d[key])}], French has [${placeholders(fr[key])}]`);
      }
    }
    for (const key of Object.keys(d)) if (!(key in fr)) fail(file, `"${key}" exists in ${lang} but not in French`);
  }
}

// Every text key named in the code exists: tx('key') in app.js, data-i18n*="key" in index.html.
// (Keys built at run time, such as 'cat' + n, cannot be checked here.)
function checkTextKeys() {
  const fr = I18N.D.fr;
  const uses = [
    [WWW + '/app.js', /\btx\(\s*'([a-z0-9_]+)'\s*[,)]/g],
    [WWW + '/index.html', /data-i18n(?:-html|-ph|-title)?="([a-z0-9_]+)"/g],
  ];
  for (const [file, re] of uses) {
    const text = read(file);
    for (const m of text.matchAll(re)) {
      if (!(m[1] in fr)) fail(file, `line ${lineOf(text, m.index)}: text "${m[1]}" does not exist in i18n.js`);
    }
  }
}

// ================================================================================================
// Interface conventions
// ================================================================================================

// Lists are chosen with the full-screen wheel (picker() in app.js), never with a native <select>.
function checkNoSelect() {
  for (const file of [WWW + '/index.html', WWW + '/app.js']) {
    const text = read(file);
    for (const m of text.matchAll(/<select\b|createElement\(\s*['"]select['"]/g)) {
      fail(file, `line ${lineOf(text, m.index)}: native <select>; use the wheel (picker(), class fieldbtn)`);
    }
  }
}

// A function definition at the top level of a file: "function name(", "async function name(", or
// "const name = (...) =>". indent = indentation of the top level (2 inside the (function (root) {...})
// wrapper of model.js and parse.js).
function isFunctionLine(line, indent) {
  const pad = ' '.repeat(indent);
  if (!line.startsWith(pad) || line[indent] === ' ') return false;
  const code = line.slice(indent);
  return /^(async )?function [A-Za-z_$]/.test(code) || /^const [A-Za-z_$][\w$]* = (async )?(\([^)]*\)|[A-Za-z_$][\w$]*) =>/.test(code);
}

// Is there a comment above the function at line i? Going up, the lines of the same group (variables
// of the function, other one-line functions) are skipped; a comment means yes; a blank line or the
// end of the previous function ("}", "});") means no.
function hasCommentAbove(lines, i) {
  for (let j = i - 1; j >= 0; j--) {
    const t = lines[j].trim();
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return true;
    if (t === '' || t.startsWith('}') || t.startsWith(')')) return false;
  }
  return false;
}

// Every top-level function has a comment above it that says what it does and why.
function checkFunctionComments() {
  const files = [
    [WWW + '/app.js', 0],
    [WWW + '/model.js', 2],
    [WWW + '/parse.js', 2],
  ];
  for (const [file, indent] of files) {
    const lines = read(file).split('\n');
    lines.forEach((line, i) => {
      if (isFunctionLine(line, indent) && !hasCommentAbove(lines, i)) {
        fail(file, `line ${i + 1}: no comment above "${line.trim().slice(0, 60)}"`);
      }
    });
  }
}

// No long unreadable lines in the code of the interface. SVG icon paths (d="M…", 'M…') are allowed:
// they are drawings, not code to read.
function checkLineLength() {
  const files = [WWW + '/app.js', WWW + '/app.css', WWW + '/index.html', WWW + '/model.js', WWW + '/parse.js'];
  for (const file of files) {
    read(file)
      .split('\n')
      .forEach((line, i) => {
        if (line.length > LINE_MAX && !/(d="|')M[\d.]/.test(line)) {
          fail(file, `line ${i + 1}: ${line.length} characters (at most ${LINE_MAX}); split it`);
        }
      });
  }
}

// ================================================================================================
// Release
// ================================================================================================

// versionCode and versionName of app/build.gradle.
function appVersion() {
  const g = read('app/build.gradle');
  return { code: +(g.match(/versionCode (\d+)/) || [])[1], name: (g.match(/versionName '([^']+)'/) || [])[1] };
}

// The NEWS list of app.js (Settings: what's new), read without running the app.
function newsList() {
  const text = read(WWW + '/app.js');
  const m = text.match(/^const NEWS = (\[[\s\S]*?\n\]);/m);
  return m ? vm.runInNewContext(m[1]) : null;
}

// The version of app/build.gradle is at the top of NEWS, with its release date, and every text of
// NEWS exists in i18n.js.
function checkNews() {
  const file = WWW + '/app.js';
  const news = newsList();
  if (!news) return fail(file, 'NEWS list not found');
  const { name } = appVersion();
  const top = news[0];
  if (top.v !== name) fail(file, `NEWS starts with version ${top.v}, app/build.gradle says ${name}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(top.d || '')) fail(file, `NEWS version ${top.v} has no release date (d)`);
  for (const n of news) {
    for (const [kind, key] of n.items) {
      if (!['new', 'better', 'fix'].includes(kind)) fail(file, `NEWS ${n.v}: kind "${kind}" (new, better or fix)`);
      if (!(key in I18N.D.fr)) fail(file, `NEWS ${n.v}: text "${key}" does not exist in i18n.js`);
    }
  }
}

// The release notes of the current versionCode exist in the 10 languages, and no release note is
// longer than 500 characters.
function checkChangelogs() {
  const dir = 'fastlane/metadata/android';
  const langs = fs.readdirSync(path.join(ROOT, dir)).filter(l => fs.statSync(path.join(ROOT, dir, l)).isDirectory());
  if (langs.length !== LANG_COUNT) fail(dir, `${langs.length} languages, ${LANG_COUNT} expected`);
  const { code } = appVersion();
  for (const lang of langs) {
    const logs = path.join(dir, lang, 'changelogs');
    if (!fs.existsSync(path.join(ROOT, logs, code + '.txt'))) fail(logs, `${code}.txt is missing (versionCode ${code})`);
    if (!fs.existsSync(path.join(ROOT, logs))) continue;
    for (const f of fs.readdirSync(path.join(ROOT, logs))) {
      const length = [...read(path.join(logs, f)).trim()].length;
      if (length > CHANGELOG_MAX) fail(path.join(logs, f), `${length} characters (at most ${CHANGELOG_MAX})`);
    }
  }
}

// The F-Droid recipe names the version of app/build.gradle: CurrentVersion, CurrentVersionCode and
// its last build entry (versionName, versionCode, commit v<versionName>).
function checkFdroid() {
  const file = 'fdroid/app.konso.yml';
  const y = read(file);
  const { code, name } = appVersion();
  const get = re => (y.match(re) || [])[1];
  const want = [
    ['CurrentVersion', get(/^CurrentVersion: '([^']+)'/m), name],
    ['CurrentVersionCode', +get(/^CurrentVersionCode: (\d+)/m), code],
    ['last build versionName', [...y.matchAll(/versionName: '([^']+)'/g)].pop()?.[1], name],
    ['last build versionCode', +[...y.matchAll(/versionCode: (\d+)/g)].pop()?.[1], code],
    ['last build commit', [...y.matchAll(/commit: (\S+)/g)].pop()?.[1], 'v' + name],
  ];
  for (const [what, got, expected] of want) {
    if (got !== expected) fail(file, `${what} is ${got}, app/build.gradle gives ${expected}`);
  }
}

// ================================================================================================
// Public repository
// ================================================================================================

// No e-mail address in the files of the project (the repository is public), except GitHub's
// anonymous noreply addresses. Binary files and vendor/ (third-party code) are skipped.
function checkNoEmail() {
  const skip = /^(\.git|build|node_modules|\.gradle)$|^vendor$/;
  const binary = /\.(png|jpg|jpeg|webp|gif|ico|jar|keystore|jks|apk|gz|bin|wasm|ttf|woff2?)$/i;
  const walk = dir => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!skip.test(e.name)) walk(rel);
      } else if (!binary.test(e.name)) {
        const text = read(rel);
        for (const m of text.matchAll(/[\w.%+-]+@[\w-]+(\.[\w-]+)*\.[a-z]{2,}/gi)) {
          if (!/noreply/i.test(m[0])) fail(rel, `line ${lineOf(text, m.index)}: e-mail address "${m[0]}"`);
        }
      }
    }
  };
  walk('.');
}

// ================================================================================================
// Run
// ================================================================================================

const CHECKS = [
  checkTranslations,
  checkTextKeys,
  checkNoSelect,
  checkFunctionComments,
  checkLineLength,
  checkNews,
  checkChangelogs,
  checkFdroid,
  checkNoEmail,
];

for (const check of CHECKS) check();
if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problem(s). The rules are explained in CLAUDE.md.`);
  process.exit(1);
}
console.log(`All ${CHECKS.length} checks pass.`);
