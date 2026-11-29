import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { ICONS, type IconName } from './icons';

/** The icon sizes of the design system (`--icon-*` in tokens.css): 12, 14, 16, 20, 24 and 40 px. */
export type IconSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';

/** Inline SVG icon from the built-in icon set (one set, one stroke width, the sizes of the design system). */
@Component({
  selector: 'app-icon',
  templateUrl: './icon.component.html',
  styleUrl: './icon.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[style.--icon-size]': 'sizeVar()' },
})
export class IconComponent {
  private readonly sanitizer = inject(DomSanitizer);

  readonly name = input.required<IconName>();
  /** `md` (16 px) in buttons and fields, `sm` (14 px) in dense rows and small buttons, `xs` (12 px) inside text. */
  readonly size = input<IconSize>('md');

  protected readonly sizeVar = computed(() => `var(--icon-${this.size()})`);
  protected readonly html = computed<SafeHtml>(() => this.sanitizer.bypassSecurityTrustHtml(ICONS[this.name()]));
}
