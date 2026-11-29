import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ApiService } from '../../../core/api/api.service';
import { IconComponent, type IconSize } from '../icon/icon.component';

/** Game cover; a placeholder is shown when the game has no image. */
@Component({
  selector: 'app-game-thumb',
  imports: [IconComponent, TranslatePipe],
  templateUrl: './game-thumb.component.html',
  styleUrl: './game-thumb.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GameThumbComponent {
  private readonly api = inject(ApiService);

  readonly rel = input.required<string>();
  readonly hasImage = input.required<boolean>();
  readonly version = input.required<number>();
  readonly size = input(32);

  protected readonly failed = signal(false);
  /** The placeholder icon: about half the thumbnail, rounded to a size of the design system. */
  protected readonly iconSize = computed<IconSize>(() => {
    const size = this.size();
    return size >= 72 ? '2xl' : size >= 44 ? 'xl' : size >= 32 ? 'lg' : size >= 24 ? 'sm' : 'xs';
  });
  protected readonly url = computed(() => this.api.imageUrl(this.rel(), this.version()));

  constructor() {
    effect(() => {
      this.rel(); this.hasImage(); this.version();
      this.failed.set(false);
    });
  }
}
