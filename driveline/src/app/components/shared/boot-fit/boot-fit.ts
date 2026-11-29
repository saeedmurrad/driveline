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

export type FitTone = 'yes' | 'maybe' | 'no' | 'info';
export interface FitVerdict {
  tone: FitTone;
  /** The short answer, e.g. "Yes, it should fit". */
  title: string;
  /** Why, in one or two sentences. */
  detail: string;
}
/** Manufacturer boot volumes from the stock data, in litres. */
export interface BootLitres {
  seatsUp?: number;
  seatsDown?: number;
}

const litres = (n: number) => `${Math.round(n).toLocaleString('en-GB')} litres`;
const cm = (n: number) => `${Math.round(n * 10) / 10} cm`;

/**
 * Answers "will it fit?" from what is known about the vehicle: the dealer's tape
 * measurements when there are any, otherwise the manufacturer's boot volume. Volume can
 * rule an item out for certain but can never confirm a shape, so that answer is "may fit".
 */
export function fitVerdict(item: Dimensions, boot?: BootMeasurements, volume: BootLitres = {}): FitVerdict {
  const { width, height, depth } = item;
  if (!positive(width) || !positive(height) || !positive(depth)) {
    return { tone: 'info', title: 'Enter all three sizes', detail: 'Type the width, height and depth of your item and the answer appears here.' };
  }
  const measured = !!boot && [boot.openingWidth, boot.openingHeight, boot.narrowestWidth, boot.usableDepth].every(positive);
  if (measured) {
    const maxWidth = Math.min(boot.openingWidth, boot.narrowestWidth);
    const spare = (w: number, h: number, d: number) => Math.min(maxWidth - w, boot.openingHeight - h, boot.usableDepth - d);
    const asEntered = spare(width, height, depth);
    if (asEntered >= 2) {
      return { tone: 'yes', title: 'Yes, it should fit', detail: `There is at least ${cm(asEntered)} to spare on every side we measured.` };
    }
    if (asEntered >= 0) {
      return { tone: 'maybe', title: 'It is a very tight fit', detail: `There is only ${cm(asEntered)} to spare on at least one side. Bring it along so we can try it.` };
    }
    const turns: [number, number, number][] = [
      [depth, height, width], [width, depth, height], [height, width, depth], [height, depth, width], [depth, width, height],
    ];
    const turned = turns.find(([w, h, d]) => spare(w, h, d) >= 0);
    if (turned) {
      return { tone: 'maybe', title: 'It fits if you turn it', detail: `Load it ${cm(turned[0])} wide, ${cm(turned[1])} high and ${cm(turned[2])} deep.` };
    }
    const over: string[] = [];
    if (width > maxWidth) over.push(`${cm(width - maxWidth)} too wide`);
    if (height > boot.openingHeight) over.push(`${cm(height - boot.openingHeight)} too high`);
    if (depth > boot.usableDepth) over.push(`${cm(depth - boot.usableDepth)} too deep`);
    return { tone: 'no', title: 'No, it is too big', detail: `With the rear seats up it is ${over.join(' and ')}, whichever way you turn it.` };
  }

  const up = positive(volume.seatsUp ?? null) ? volume.seatsUp! : null;
  const down = positive(volume.seatsDown ?? null) ? volume.seatsDown! : null;
  const largest = down ?? up;
  if (largest === null) {
    return { tone: 'info', title: 'We have not measured this boot yet', detail: 'Ask us and we will measure it and check your item for you.' };
  }
  const itemLitres = (width * height * depth) / 1000;
  const holds = up !== null && down !== null
    ? `This boot holds ${litres(up)} with the rear seats up and ${litres(down)} with them folded.`
    : `This boot holds ${litres(largest)}${up !== null ? ' with the rear seats up' : ' with the rear seats folded'}.`;
  // With no seats-folded figure, only call it impossible when the item dwarfs the boot.
  const impossible = down !== null ? itemLitres > down : itemLitres > up! * 6;
  if (impossible) {
    return { tone: 'no', title: 'No, it will not fit', detail: `Your item takes up about ${litres(itemLitres)}. ${holds}` };
  }
  if (up !== null && itemLitres > up) {
    return { tone: 'maybe', title: 'Not with the rear seats up', detail: `Your item takes up about ${litres(itemLitres)}. ${holds} It may go in with the seats folded; ask us to check.` };
  }
  return {
    tone: 'maybe',
    title: 'It may fit',
    detail: `Your item takes up about ${litres(itemLitres)}. ${holds} We have not tape-measured this boot opening yet, so we cannot confirm the shape. Ask us and we will check it for you.`,
  };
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
    const verdict = fitVerdict(this.item.dimensions(), boot, {
      seatsUp: vehicle.bootSpaceSeatsUpLitres,
      seatsDown: vehicle.bootSpaceSeatsDownLitres,
    });
    return { vehicle, boot, verdict };
  }));

  protected setDimension(axis: Axis, value: number | null): void {
    this.item.dimensions.update(current => ({ ...current, [axis]: value }));
  }
}
