import { ApplicationRef, type ComponentRef, EnvironmentInjector, Injectable, createComponent, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { TooltipComponent } from './tooltip.component';
import { placeTooltip } from './tooltip.logic';

/** Places the one tooltip bubble of the app next to an element. */
@Injectable({ providedIn: 'root' })
export class TooltipService {
  private readonly appRef = inject(ApplicationRef);
  private readonly injector = inject(EnvironmentInjector);
  private readonly document = inject(DOCUMENT);
  private ref: ComponentRef<TooltipComponent> | null = null;
  private owner: Element | null = null;

  get id(): string {
    return this.bubble().instance.id;
  }

  show(owner: Element, text: string): void {
    if (!text) return;
    const bubble = this.bubble();
    this.owner = owner;
    bubble.instance.text.set(text);
    bubble.changeDetectorRef.detectChanges(); // measured with the new text
    const tip = (bubble.location.nativeElement as HTMLElement).getBoundingClientRect();
    const place = placeTooltip(owner.getBoundingClientRect(), tip, this.document.documentElement.clientWidth);
    bubble.instance.below.set(place.below);
    bubble.instance.top.set(place.top);
    bubble.instance.left.set(place.left);
    bubble.instance.visible.set(true);
    bubble.changeDetectorRef.detectChanges();
  }

  hide(owner?: Element): void {
    if (!this.ref || (owner && owner !== this.owner)) return;
    this.owner = null;
    this.ref.instance.visible.set(false);
    this.ref.changeDetectorRef.detectChanges();
  }

  private bubble(): ComponentRef<TooltipComponent> {
    if (!this.ref) {
      this.ref = createComponent(TooltipComponent, { environmentInjector: this.injector });
      this.appRef.attachView(this.ref.hostView);
      this.document.body.appendChild(this.ref.location.nativeElement as HTMLElement);
    }
    return this.ref;
  }
}
