import { Component, Injectable, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { BOOT_MEASUREMENTS, type BootMeasurements } from '../../../data/boot-measurements';
import type { Vehicle } from '../../../models/vehicle.model';

type Axis = 'width' | 'height' | 'depth';
type Dimensions = Record<Axis, number | null>;

function positive(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value > 0;
}

export function fitResult(item: Dimensions, boot?: BootMeasurements): string {
  if (!boot || ![boot.openingWidth, boot.openingHeight, boot.narrowestWidth, boot.usableDepth].every(positive)) {
    return 'Awaiting dealer measurements';
  }
  const { width, height, depth } = item;
  if (!positive(width) || !positive(height) || !positive(depth)) return 'Enter all three item dimensions';
  const clearance = Math.min(boot.openingWidth - width, boot.narrowestWidth - width,
    boot.openingHeight - height, boot.usableDepth - depth);
  if (clearance < 0) return 'Exceeds a measurement in this orientation';
  if (clearance === 0) return 'No clearance on at least one measurement';
  return 'Within the recorded measurements';
}

@Injectable({ providedIn: 'root' })
export class BootFitItem {
  readonly dimensions = signal<Dimensions>({ width: null, height: null, depth: null });
  readonly note = computed(() => {
    const { width, height, depth } = this.dimensions();
    return positive(width) && positive(height) && positive(depth)
      ? `I’d like to bring an item to check the boot fit: ${width} cm wide × ${height} cm high × ${depth} cm deep.`
      : '';
  });
}

@Component({
  selector: 'app-boot-fit',
  imports: [FormsModule, RouterLink],
  templateUrl: './boot-fit.html',
})
export class BootFitComponent {
  readonly vehicles = input.required<readonly Vehicle[]>();
  readonly comparing = input(false);
  readonly allowViewing = input(false);
  readonly viewing = output<string>();
  protected readonly item = inject(BootFitItem);
  protected readonly axes: readonly Axis[] = ['width', 'height', 'depth'];
  protected readonly results = computed(() => this.vehicles().map(vehicle => {
    const boot = BOOT_MEASUREMENTS[vehicle.registration?.toUpperCase().replace(/\s/g, '') ?? ''];
    return { vehicle, boot, result: fitResult(this.item.dimensions(), boot) };
  }));

  protected setDimension(axis: Axis, value: number | null): void {
    this.item.dimensions.update(current => ({ ...current, [axis]: value }));
  }
}
