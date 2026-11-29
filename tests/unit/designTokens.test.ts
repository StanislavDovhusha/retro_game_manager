import '../helpers/env.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * The colour tokens of client/src/tokens.css keep the WCAG 2.1 AA contrast in both themes: text 4.5:1, icons and
 * the borders that identify a control 3:1, against every surface the token is used on.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const css = fs.readFileSync(path.join(root, 'client/src/tokens.css'), 'utf8');

/** The custom properties declared in the first block that matches `selector`. */
function block(selector: string): Map<string, string> {
  const start = css.search(new RegExp(`(^|\\n)${selector.replace('.', '\\.')} \\{`));
  assert.ok(start >= 0, `no ${selector} block in tokens.css`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start));
  const vars = new Map<string, string>();
  for (const m of body.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/--([\w-]+):\s*([^;]+);/g)) vars.set(m[1]!, m[2]!.trim());
  return vars;
}
const light = block(':root');
const dark = new Map([...light, ...block('.dark')]);

/** "r g b" channels of a token, following `var(--…)` references. */
function channels(theme: Map<string, string>, name: string): [number, number, number] {
  let value = theme.get(name);
  for (let i = 0; value && value.startsWith('var(') && i < 5; i++) value = theme.get(value.slice(6, -1));
  assert.ok(value, `--${name} is not defined`);
  const parts = value.split(/\s+/).map(Number);
  assert.equal(parts.length, 3, `--${name}: RGB channels expected, got "${value}"`);
  return parts as [number, number, number];
}
const luminance = ([r, g, b]: number[]): number => {
  const lin = (c: number) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
};
const contrast = (a: number[], b: number[]): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

const SURFACES = ['c-app', 'c-surface', 'c-canvas', 'c-sunken', 'c-tint', 'c-field', 'c-control'];
const TEXT = ['c-fg', 'c-fg-strong', 'c-fg-secondary', 'c-accent-text', 'c-danger', 'c-warning', 'c-success'];

for (const [name, theme] of [
  ['light', light],
  ['dark', dark],
] as const) {
  test(`${name} theme: every text colour reads at 4.5:1 on every surface`, () => {
    for (const fg of TEXT) {
      for (const bg of SURFACES) {
        const ratio = contrast(channels(theme, fg), channels(theme, bg));
        assert.ok(ratio >= 4.5, `--${fg} on --${bg}: ${ratio.toFixed(2)}:1`);
      }
    }
  });

  test(`${name} theme: text on accent and danger fills reads at 4.5:1`, () => {
    for (const fill of ['c-accent', 'c-accent-hover', 'c-danger-solid', 'c-danger-solid-hover']) {
      const ratio = contrast(channels(theme, 'c-on-accent'), channels(theme, fill));
      assert.ok(ratio >= 4.5, `white on --${fill}: ${ratio.toFixed(2)}:1`);
    }
  });

  test(`${name} theme: control borders, icons and the focus ring stand out at 3:1`, () => {
    for (const bg of ['c-surface', 'c-canvas', 'c-sunken', 'c-field', 'c-control']) {
      for (const fg of ['c-control-border', 'c-focus']) {
        const ratio = contrast(channels(theme, fg), channels(theme, bg));
        assert.ok(ratio >= 3, `--${fg} on --${bg}: ${ratio.toFixed(2)}:1`);
      }
    }
    for (const bg of ['c-strong', 'c-surface', 'c-tint']) {
      const ratio = contrast(channels(theme, 'c-fg-subtle'), channels(theme, bg));
      assert.ok(ratio >= 3, `--c-fg-subtle on --${bg}: ${ratio.toFixed(2)}:1`);
    }
  });
}

test('the spacing, radius and type scales are complete', () => {
  for (const step of [1, 2, 3, 4, 6, 8, 12]) assert.equal(light.get(`space-${step}`), `${step * 4}px`);
  for (const size of ['2xs', 'xs', 'sm', 'md', 'lg', 'xl']) {
    assert.ok(light.get(`text-${size}`) && light.get(`leading-${size}`), `text-${size}`);
  }
  for (const radius of ['sm', 'md', 'lg', 'xl', 'full']) assert.ok(light.get(`radius-${radius}`), `radius-${radius}`);
});

test('reduced motion makes the duration tokens instant', () => {
  const reduced = css.slice(css.indexOf('prefers-reduced-motion'));
  for (const d of ['fast', 'base', 'slow']) assert.match(reduced, new RegExp(`--duration-${d}: 0ms`));
});

/** `fg` over `bg` with opacity `alpha`, as the browser paints it. */
const blend = (fg: number[], bg: number[], alpha: number): number[] => fg.map((c, i) => c * alpha + bg[i]! * (1 - alpha));
const hex = (value: string): number[] => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));

for (const [name, theme] of [
  ['light', light],
  ['dark', dark],
] as const) {
  test(`${name} theme: composite colours (tooltip, selected row, tinted badges) read at 4.5:1`, () => {
    const pairs: [string, number[], number[]][] = [
      ['tooltip', channels(theme, 'c-surface'), channels(theme, 'c-fg-strong')],
      ['text on the selected row', channels(theme, 'c-fg'), blend(channels(theme, 'c-accent'), channels(theme, 'c-canvas'), 0.15)],
      [
        'secondary text on the selected row',
        channels(theme, 'c-fg-secondary'),
        blend(channels(theme, 'c-accent'), channels(theme, 'c-canvas'), 0.15),
      ],
    ];
    for (const [tone, text] of [
      ['c-success', 'c-success'],
      ['c-warning', 'c-warning'],
      ['c-danger', 'c-danger'],
      ['c-accent', 'c-accent-text'],
    ]) {
      pairs.push([`badge ${tone}`, channels(theme, text!), blend(channels(theme, tone!), channels(theme, 'c-surface'), 0.12)]);
    }
    for (const [label, fg, bg] of pairs) {
      const ratio = contrast(fg, bg);
      assert.ok(ratio >= 4.5, `${label}: ${ratio.toFixed(2)}:1`);
    }
  });
}

test('platform cards and drawn covers: the text reads at 4.5:1 on every palette under the 15 % veil', () => {
  const veil = 0.15; // platform-card.component.scss (--card-veil) and game-card.component.scss
  for (const file of fs.readdirSync(path.join(root, 'devices')).filter((f) => f.endsWith('.json'))) {
    const profile = JSON.parse(fs.readFileSync(path.join(root, 'devices', file), 'utf8')) as {
      platforms?: { folder: string; cover?: { from: string; to: string; text?: string } }[];
    };
    for (const platform of profile.platforms ?? []) {
      const cover = platform.cover;
      if (!cover) continue;
      const text = hex(cover.text || '#ffffff');
      for (const end of [cover.from, cover.to]) {
        const ratio = contrast(text, blend([0, 0, 0], hex(end), veil));
        assert.ok(ratio >= 4.5, `${file} ${platform.folder}: ${cover.text || '#ffffff'} on ${end}: ${ratio.toFixed(2)}:1`);
      }
    }
  }
});
