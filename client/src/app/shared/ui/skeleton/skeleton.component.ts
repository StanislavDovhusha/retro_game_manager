import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** A placeholder of the size of the content that is still loading (a cover, a line of text). */
@Component({
  selector: 'app-skeleton',
  template: '',
  styleUrl: './skeleton.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'aria-hidden': 'true',
    '[style.width]': 'width()',
    '[style.height]': 'height()',
    '[style.border-radius]': '"var(--radius-" + radius() + ")"',
  },
})
export class SkeletonComponent {
  readonly width = input('100%');
  readonly height = input('1em');
  readonly radius = input<'sm' | 'md' | 'lg' | 'full'>('sm');
}
