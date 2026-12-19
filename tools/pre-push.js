#!/usr/bin/env node
/*
 * Konso — checks run before a coding agent pushes (Claude Code hook, see .claude/settings.json).
 *
 * Claude Code gives this script, on its input, the shell command the agent is about to run (JSON:
 * {tool_input: {command}}). When it is a "git push", the script runs the quick checks of the project:
 * the rules (tools/check.js), ESLint when it is installed, and the unit tests. If one fails, it exits
 * with 2: Claude Code then cancels the push and shows the agent what failed, so it fixes it first.
 * Any other command goes through untouched. Works the same by hand: node tools/pre-push.js --run
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

// The command Claude Code is about to run, read from the hook's input ('' if there is none).
function pendingCommand() {
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
    return (input.tool_input && input.tool_input.command) || '';
  } catch (e) {
    return '';
  }
}

// Run one check in the project folder; returns its output if it failed, null if it passed.
function run(name, cmd, args) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', shell: process.platform === 'win32' });
  if (r.status === 0) return null;
  return `== ${name} failed\n${(r.stdout || '') + (r.stderr || '')}`.trim();
}

// The quick checks before a push, with their failures (empty list = all good). ESLint is skipped
// when it is not installed here (the "Tests" workflow always runs it).
function checks() {
  const tests = fs.readdirSync(path.join(ROOT, 'test')).filter(f => f.endsWith('.test.js'));
  const list = [
    run('Project rules (node tools/check.js)', 'node', ['tools/check.js']),
    run('Unit tests (node --test)', 'node', ['--test', ...tests.map(f => path.join('test', f))]),
  ];
  if (fs.existsSync(path.join(ROOT, 'node_modules', 'eslint'))) {
    list.push(run('ESLint (npx eslint .)', 'npx', ['eslint', '.']));
  }
  return list.filter(Boolean);
}

const byHand = process.argv.includes('--run');
if (byHand || /\bgit\b[^|;&]*\bpush\b/.test(pendingCommand())) {
  const failed = checks();
  if (failed.length) {
    console.error(failed.join('\n\n'));
    console.error('\nPush cancelled: fix these problems first (rules explained in CLAUDE.md).');
    process.exit(2);
  }
  if (byHand) console.log('All checks pass.');
}
