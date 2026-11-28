import { Injectable, computed, effect, inject, signal } from '@angular/core';
import type { Unsubscribe } from 'firebase/firestore';
import { firebaseStorage, firestore } from './firebase-client';
import { LeadsService } from './leads.service';
import {
  LEGACY_DEALER_ID,
  PLAN_VEHICLE_LIMITS,
  dealerSiteFrom,
  emptyDealerSite,
  onSaleCount,
  type DealerSite,
  type HubVehicle,
  type StockStatus,
} from '../models/hub.model';

const ACTIVE_DEALER_KEY = 'dl.hub.dealer';
/** Longest edge of an uploaded photo, in pixels. Phone photos are far larger than a website needs. */
const PHOTO_MAX_EDGE = 1600;
const LOGO_MAX_EDGE = 600;

/**
 * The Hub's data: the dealer being managed, its stock and photos, and its website
 * settings. Everything is read and written straight to Firebase; firestore.rules and
 * storage.rules decide what each login may touch.
 */
@Injectable({ providedIn: 'root' })
export class HubAdminService {
  private readonly leads = inject(LeadsService);

  readonly staff = this.leads.staff;
  readonly isSuper = computed(() => this.staff()?.role === 'super');

  /** Dealer chosen by an SNA Tech login; dealer logins always use their own. */
  private readonly chosenDealerId = signal<string | null>(null);
  readonly dealerId = computed(() => {
    const s = this.staff();
    if (!s) return null;
    return s.role === 'super' ? (this.chosenDealerId() ?? s.dealerId) : s.dealerId;
  });

  /** Website settings of the dealer being managed: undefined while loading, null when none exist yet. */
  readonly dealer = signal<DealerSite | null | undefined>(undefined);
  readonly vehicles = signal<HubVehicle[]>([]);
  readonly vehiclesLoaded = signal(false);
  readonly loadError = signal<string | null>(null);
  /** Every dealer (SNA Tech logins only). */
  readonly dealers = signal<DealerSite[]>([]);

  /** Name for the top of the Hub. Never shows one dealer's name while another's is loading. */
  readonly displayName = computed(() => this.dealer()?.name || (this.dealerId() === LEGACY_DEALER_ID ? 'DriveLine' : ''));

  readonly vehicleLimit = computed(() => {
    const d = this.dealer();
    return d ? PLAN_VEHICLE_LIMITS[d.plan] ?? null : null;
  });
  readonly onSale = computed(() => onSaleCount(this.vehicles()));
  /** No room for another vehicle on sale. */
  readonly atLimit = computed(() => {
    const limit = this.vehicleLimit();
    return limit !== null && this.onSale() >= limit;
  });

  private unsubDealer: Unsubscribe | null = null;
  private unsubVehicles: Unsubscribe | null = null;
  private watching: string | null = null;

  constructor() {
    try {
      this.chosenDealerId.set(sessionStorage.getItem(ACTIVE_DEALER_KEY));
    } catch {
      // storage blocked
    }
    effect(() => {
      const id = this.dealerId();
      if (id === this.watching) return;
      this.stop();
      this.watching = id;
      if (!id) return;
      this.leads.showDealer(id);
      void this.watch(id);
    });
    effect(() => {
      if (this.isSuper()) void this.loadDealers();
    });
  }

  /** SNA Tech: switch to another dealer. */
  openDealer(id: string): void {
    if (!this.isSuper()) return;
    this.chosenDealerId.set(id);
    try {
      sessionStorage.setItem(ACTIVE_DEALER_KEY, id);
    } catch {
      // storage blocked
    }
  }

  private stop(): void {
    this.unsubDealer?.();
    this.unsubVehicles?.();
    this.unsubDealer = this.unsubVehicles = null;
    this.dealer.set(undefined);
    this.vehicles.set([]);
    this.vehiclesLoaded.set(false);
    this.loadError.set(null);
  }

  private async watch(id: string): Promise<void> {
    const db = await firestore();
    const { collection, doc, onSnapshot } = await import('firebase/firestore');
    if (this.watching !== id) return;
    this.unsubDealer = onSnapshot(
      doc(db, 'dealers', id),
      (snap) => this.dealer.set(snap.exists() ? dealerSiteFrom(id, snap.data()) : null),
      () => this.dealer.set(null),
    );
    this.unsubVehicles = onSnapshot(
      collection(db, 'dealers', id, 'vehicles'),
      (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as HubVehicle), id: d.id }));
        list.sort((a, b) => (b.dateAdded ?? '').localeCompare(a.dateAdded ?? '') || a.make.localeCompare(b.make));
        this.vehicles.set(list);
        this.vehiclesLoaded.set(true);
        this.loadError.set(null);
      },
      () => {
        this.vehiclesLoaded.set(true);
        this.loadError.set('Could not load the stock list. Check your connection and that you are signed in.');
      },
    );
  }

  // ---------- stock ----------

  /** A new id for a vehicle that has not been saved yet (photos need it for their folder). */
  async newVehicleId(): Promise<string> {
    const db = await firestore();
    const { collection, doc } = await import('firebase/firestore');
    return doc(collection(db, 'dealers', this.requireDealer(), 'vehicles')).id;
  }

  async saveVehicle(v: HubVehicle): Promise<void> {
    const id = this.requireDealer();
    const db = await firestore();
    const { doc, serverTimestamp, setDoc } = await import('firebase/firestore');
    const images = (v.images ?? []).filter(Boolean);
    const data: Record<string, unknown> = {
      ...v,
      registration: (v.registration ?? '').replace(/\s+/g, '').toUpperCase(),
      features: (v.features ?? []).map((f) => f.trim()).filter(Boolean),
      images,
      thumbnailImage: images[0] ?? '',
      photosPending: images.length === 0,
      updatedAt: serverTimestamp(),
      updatedBy: this.staff()?.email ?? '',
    };
    delete data['id'];
    for (const k of Object.keys(data)) if (data[k] === undefined) delete data[k];
    await setDoc(doc(db, 'dealers', id, 'vehicles', v.id), data);
  }

  async setStatus(v: HubVehicle, status: StockStatus): Promise<void> {
    const db = await firestore();
    const { deleteField, doc, serverTimestamp, updateDoc } = await import('firebase/firestore');
    await updateDoc(doc(db, 'dealers', this.requireDealer(), 'vehicles', v.id), {
      status,
      soldAt: status === 'sold' ? new Date().toISOString().slice(0, 10) : deleteField(),
      updatedAt: serverTimestamp(),
      updatedBy: this.staff()?.email ?? '',
    });
  }

  /** Removes the vehicle and its photos for good. */
  async deleteVehicle(v: HubVehicle): Promise<void> {
    const db = await firestore();
    const { deleteDoc, doc } = await import('firebase/firestore');
    await deleteDoc(doc(db, 'dealers', this.requireDealer(), 'vehicles', v.id));
    await Promise.all((v.images ?? []).map((url) => this.deleteFile(url)));
  }

  /** Shrinks a photo in the browser and stores it; resolves with its public address. */
  async uploadVehiclePhoto(vehicleId: string, file: File): Promise<string> {
    const blob = await shrinkImage(file, PHOTO_MAX_EDGE);
    const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    return this.upload(`dealers/${this.requireDealer()}/vehicles/${vehicleId}/${name}`, blob);
  }

  async uploadLogo(file: File): Promise<string> {
    const keepPng = file.type === 'image/png';
    const blob = await shrinkImage(file, LOGO_MAX_EDGE, keepPng ? 'image/png' : 'image/jpeg');
    return this.upload(`dealers/${this.requireDealer()}/site/logo-${Date.now()}.${keepPng ? 'png' : 'jpg'}`, blob);
  }

  private async upload(path: string, blob: Blob): Promise<string> {
    const storage = await firebaseStorage();
    const { getDownloadURL, ref, uploadBytes } = await import('firebase/storage');
    const r = ref(storage, path);
    await uploadBytes(r, blob, { contentType: blob.type, cacheControl: 'public,max-age=31536000,immutable' });
    return getDownloadURL(r);
  }

  /** Deletes a stored file by its public address. A file that is already gone is not an error. */
  async deleteFile(url: string): Promise<void> {
    try {
      const storage = await firebaseStorage();
      const { deleteObject, ref } = await import('firebase/storage');
      await deleteObject(ref(storage, url));
    } catch {
      // already removed, or not one of ours
    }
  }

  // ---------- website settings ----------

  async saveDealer(site: DealerSite): Promise<void> {
    const db = await firestore();
    const { doc, serverTimestamp, setDoc } = await import('firebase/firestore');
    const { id, updatedAt: _ignored, ...data } = site;
    await setDoc(
      doc(db, 'dealers', id),
      { ...data, updatedAt: serverTimestamp(), updatedBy: this.staff()?.email ?? '' },
      { merge: true },
    );
  }

  // ---------- SNA Tech ----------

  async loadDealers(): Promise<void> {
    const db = await firestore();
    const { collection, getDocs } = await import('firebase/firestore');
    try {
      const snap = await getDocs(collection(db, 'dealers'));
      this.dealers.set(
        snap.docs.map((d) => dealerSiteFrom(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name)),
      );
    } catch {
      this.dealers.set([]);
    }
  }

  /** Creates a dealer with an empty website. Fails if the id is already taken. */
  async createDealer(id: string, name: string, plan: DealerSite['plan']): Promise<void> {
    const db = await firestore();
    const { doc, getDoc } = await import('firebase/firestore');
    if ((await getDoc(doc(db, 'dealers', id))).exists()) throw new Error('exists');
    await this.saveDealer({ ...emptyDealerSite(id, name), plan });
    await this.loadDealers();
  }

  private requireDealer(): string {
    const id = this.dealerId();
    if (!id) throw new Error('Not signed in');
    return id;
  }
}

/** Resizes an image file so its longest edge is at most `maxEdge` pixels. */
async function shrinkImage(file: File, maxEdge: number, type: 'image/jpeg' | 'image/png' = 'image/jpeg'): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Not an image');
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  if (type === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read that image'))), type, 0.85),
  );
}
