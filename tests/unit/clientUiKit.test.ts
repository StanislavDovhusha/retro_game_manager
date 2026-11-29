import '../helpers/env.ts';
import '../helpers/clientAlias.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

interface TooltipLogic {
  TOOLTIP_GAP: number;
  TOOLTIP_EDGE: number;
  placeTooltip(
    owner: { top: number; bottom: number; left: number; width: number },
    tip: { width: number; height: number },
    viewportWidth: number,
  ): { top: number; left: number; below: boolean };
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const app = path.join(root, 'client/src/app');
const { placeTooltip, TOOLTIP_GAP, TOOLTIP_EDGE } = (await import(
  pathToFileURL(path.join(app, 'shared/ui/tooltip/tooltip.logic.ts')).href
)) as TooltipLogic;

test('tooltip: centred above the element, below it when there is no room above', () => {
  const tip = { width: 100, height: 24 };
  assert.deepEqual(placeTooltip({ top: 200, bottom: 232, left: 400, width: 32 }, tip, 1280), {
    top: 200 - 24 - TOOLTIP_GAP,
    left: 416 - 50,
    below: false,
  });
  const atTop = placeTooltip({ top: 10, bottom: 42, left: 400, width: 32 }, tip, 1280);
  assert.equal(atTop.below, true);
  assert.equal(atTop.top, 42 + TOOLTIP_GAP);
});

test('tooltip: stays inside the window at both edges', () => {
  const tip = { width: 200, height: 24 };
  assert.equal(placeTooltip({ top: 300, bottom: 332, left: 0, width: 32 }, tip, 1280).left, TOOLTIP_EDGE);
  assert.equal(placeTooltip({ top: 300, bottom: 332, left: 1260, width: 20 }, tip, 1280).left, 1280 - 200 - TOOLTIP_EDGE);
  assert.equal(placeTooltip({ top: 300, bottom: 332, left: 10, width: 20 }, { width: 2000, height: 24 }, 900).left, TOOLTIP_EDGE);
});

/** Every file of the client, read once. */
const files: string[] = [];
(function walk(dir: string): void {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full);
    else if (/\.(html|ts|scss)$/.test(name)) files.push(full);
  }
})(app);
const read = (file: string) => fs.readFileSync(file, 'utf8');

test('the building blocks of shared/ui are used instead of the old global classes', () => {
  for (const file of files.filter((f) => f.endsWith('.html'))) {
    const src = read(file);
    for (const m of src.matchAll(/\sclass="([^"]*)"/g)) {
      const classes = m[1]!.split(/\s+/);
      for (const old of ['btn', 'btn-primary', 'btn-danger', 'btn-icon', 'muted', 'panel', 'badge', 'input', 'animate-spin']) {
        assert.ok(!classes.includes(old), `${path.relative(app, file)}: class "${old}" (use the shared/ui component)`);
      }
    }
    assert.ok(!/\[class\.btn-/.test(src), `${path.relative(app, file)}: [class.btn-…]`);
    // A native tooltip is invisible to the keyboard: native elements use appTooltip.
    for (const m of src.matchAll(/<([a-z][a-z0-9-]*)\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)) {
      if (!m[1]!.includes('-'))
        assert.ok(!/\s(\[title\]|\[attr\.title\]|title)=/.test(m[0]), `${path.relative(app, file)}: title on <${m[1]}>`);
    }
  }
});

test('component styles use the design tokens, not raw colours', () => {
  for (const file of files.filter((f) => f.endsWith('.scss'))) {
    const src = read(file)
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(src), `${path.relative(app, file)}: hex colour`);
    assert.ok(!/rgba?\(\s*\d/.test(src), `${path.relative(app, file)}: rgb() with a raw value`);
  }
});
