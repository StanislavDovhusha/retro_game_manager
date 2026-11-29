import '../helpers/env.ts';
import '../helpers/clientAlias.ts';
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

interface ModalLogic {
  trapTab(current: number, count: number, back: boolean): number;
  FOCUSABLE: string;
}
const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/src/app/shared/ui/modal/modal.logic.ts');
const { trapTab, FOCUSABLE } = (await import(pathToFileURL(file).href)) as ModalLogic;

test('modal: Tab stays inside the dialog', () => {
  assert.equal(trapTab(4, 5, false), 0, 'from the last element Tab goes back to the first');
  assert.equal(trapTab(0, 5, true), 4, 'from the first element Shift+Tab goes to the last');
  assert.equal(trapTab(2, 5, false), -1, 'in the middle the browser moves on');
  assert.equal(trapTab(2, 5, true), -1);
  assert.equal(trapTab(-1, 5, false), 0, 'from the dialog itself Tab goes to the first element');
  assert.equal(trapTab(-1, 5, true), 4, 'and Shift+Tab to the last');
  assert.equal(trapTab(-1, 0, false), -1, 'nothing to focus');
});

test('modal: disabled and hidden controls are not in the Tab order', () => {
  for (const part of ['button:not([disabled])', 'input:not([disabled]):not([type="hidden"])', '[tabindex]:not([tabindex="-1"])']) {
    assert.ok(FOCUSABLE.includes(part), part);
  }
});
