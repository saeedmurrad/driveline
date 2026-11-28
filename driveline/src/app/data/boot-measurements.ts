// Dealer tape measurements in centimetres, with rear seats upright. Keep these
// separate from generated stock so a stock sync cannot overwrite them.
export interface BootMeasurements {
  openingWidth: number;
  openingHeight: number;
  narrowestWidth: number;
  usableDepth: number;
  photoUrl?: string;
}

// Use the registration without spaces, in uppercase. Add a record only after
// measuring the actual vehicle. A photo should show the tape in that vehicle.
export const BOOT_MEASUREMENTS: Readonly<Record<string, BootMeasurements | undefined>> = {};
