/**
 * Pure focus rules of the modal window (no Angular here: tested from the root `tests/`).
 */

/** The elements the Tab key can reach inside a dialog. */
export const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Tab inside a dialog: the index of the element to focus, or -1 to let the browser move on. From the last element
 * Tab goes back to the first, Shift+Tab from the first goes to the last; with the focus outside the list (the dialog
 * itself) Tab goes to the first and Shift+Tab to the last.
 */
export function trapTab(current: number, count: number, back: boolean): number {
  if (count === 0) return -1;
  if (current < 0) return back ? count - 1 : 0;
  if (back && current === 0) return count - 1;
  if (!back && current === count - 1) return 0;
  return -1;
}
