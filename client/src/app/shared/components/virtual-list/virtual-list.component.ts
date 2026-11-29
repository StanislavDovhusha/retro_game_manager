import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, TemplateRef, afterNextRender, computed, contentChild, effect, inject,
  input, signal, untracked, viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';

/** Row template context: `<ng-template #row let-i>`. */
export interface RowContext {
  $implicit: number;
}

/**
 * Virtual list with a fixed row height: only the visible rows and a small buffer are in the DOM.
 * A spacer sets the full height, so the scrollbar behaves as usual and the scroll position
 * is not reset when the data is refreshed.
 * Templates: `#row` (a row), `#header` (sticky header, optional), `#empty` (shown when there are no rows).
 */
@Component({
  selector: 'app-virtual-list',
  imports: [NgTemplateOutlet],
  templateUrl: './virtual-list.component.html',
  styleUrl: './virtual-list.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VirtualListComponent {
  readonly count = input.required<number>();
  readonly rowHeight = input.required<number>();
  /** How many rows to render beyond the visible area (buffer). */
  readonly overscan = input(8);
  readonly headerHeight = input(0);
  /** Minimum content width: when it is wider than the window, horizontal scrolling appears. */
  readonly minWidth = input<number | null>(null);
  /** When the value changes the scroll position returns to the top (filter or sort change). */
  readonly resetKey = input<unknown>(null);
  readonly itemKey = input.required<(index: number) => string>();
  readonly className = input('');

  protected readonly rowTpl = contentChild.required<TemplateRef<RowContext>>('row');
  protected readonly headerTpl = contentChild<TemplateRef<unknown>>('header');
  protected readonly emptyTpl = contentChild<TemplateRef<unknown>>('empty');
  private readonly scroller = viewChild<ElementRef<HTMLDivElement>>('scroller');

  private readonly top = signal(0);
  private readonly height = signal(600);
  /** The inner width of the scrolled area (without the scrollbar); 0 until it is measured. */
  readonly width = signal(0);
  private frame = 0;

  /** The row at the top edge of the visible area (under the sticky header). */
  readonly topIndex = computed(() => Math.max(0, Math.min(this.count() - 1, Math.floor(this.top() / this.rowHeight()))));

  protected readonly indices = computed(() => {
    const rowHeight = this.rowHeight();
    const start = Math.max(0, Math.floor(this.top() / rowHeight) - this.overscan());
    const end = Math.min(this.count(), Math.ceil((this.top() + this.height()) / rowHeight) + this.overscan());
    const out: number[] = [];
    for (let i = start; i < end; i += 1) out.push(i);
    return out;
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.scroller()?.nativeElement;
      if (!el) return;
      const measure = () => {
        this.height.set(el.clientHeight);
        this.width.set(el.clientWidth);
      };
      measure();
      // The window, a side panel or the scrollbar coming and going: all of them change the content box.
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      destroyRef.onDestroy(() => observer.disconnect());
    });
    destroyRef.onDestroy(() => cancelAnimationFrame(this.frame));

    effect(() => {
      this.resetKey();
      const el = this.scroller()?.nativeElement; // the element does not exist before the first render
      untracked(() => {
        if (el) el.scrollTop = 0;
        this.top.set(0);
      });
    });
  }

  protected onScroll(): void {
    if (this.frame) return; // at most one update per frame
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const el = this.scroller()?.nativeElement;
      if (el) this.top.set(el.scrollTop);
    });
  }

  /**
   * Scrolls to a row: `nearest` only as far as needed to show it fully (nothing moves when it is on screen),
   * `start` puts it at the top edge of the visible area.
   */
  scrollToIndex(index: number, align: 'nearest' | 'start' = 'nearest'): void {
    const el = this.scroller()?.nativeElement;
    if (!el || index < 0) return;
    const header = this.headerHeight();
    const itemTop = header + index * this.rowHeight();
    const itemBottom = itemTop + this.rowHeight();
    if (align === 'start') el.scrollTop = itemTop - header;
    else if (itemTop < el.scrollTop + header) el.scrollTop = itemTop - header;
    else if (itemBottom > el.scrollTop + el.clientHeight) el.scrollTop = itemBottom - el.clientHeight;
    this.top.set(el.scrollTop);
  }

  /** How many whole rows fit into the visible area (read from the page, so it is right before the first measure too). */
  visibleRows(): number {
    const el = this.scroller()?.nativeElement;
    const height = (el?.clientHeight ?? this.height()) - this.headerHeight();
    return Math.max(1, Math.floor(height / this.rowHeight()));
  }
}
