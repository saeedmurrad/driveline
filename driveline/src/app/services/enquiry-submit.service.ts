import { Injectable, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { PlatformApiService } from './platform-api.service';
import { DealerContextService } from './dealer-context.service';
import { openSalesEnquiryEmail } from '../utils/enquiry-mailto';
import { firebaseConfigured } from './firebase-client';
import { LeadsService } from './leads.service';
import { leadFromEnquiry } from '../models/lead.model';
import { AlertsService } from './alerts.service';

export interface PlatformEnquiryPayload {
  type: string;
  subject: string;
  payload: Record<string, unknown>;
  vehicleId?: string;
  mailtoSubject: string;
  mailtoBody: string;
}

@Injectable({ providedIn: 'root' })
export class EnquirySubmitService {
  private readonly api = inject(PlatformApiService);
  private readonly dealerContext = inject(DealerContextService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly leads = inject(LeadsService);
  private readonly alerts = inject(AlertsService);
  /** Enquiries being sent right now: a second press of Send (a double-click) is ignored, not saved twice. */
  private readonly inFlight = new Set<string>();

  async submit(
    enquiry: PlatformEnquiryPayload,
    callbacks: {
      onSuccess: () => void;
      onError: (message: string) => void;
      setSubmitting: (value: boolean) => void;
    },
  ): Promise<void> {
    if (!isPlatformBrowser(this.platformId)) {
      callbacks.onError('This form only works in the browser.');
      return;
    }

    const key = `${enquiry.type}\n${enquiry.mailtoBody}`;
    if (this.inFlight.has(key)) return;

    // With no connection, say so and keep the form as typed. Trying anyway would queue the write inside
    // Firestore, which sends it on its own once the connection is back: the customer, told it failed, sends
    // again and the dealer gets it twice.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      callbacks.onError(`You seem to be offline, so this was not sent. What you typed is still here: press Send again when you are back online, or call us on ${this.dealerContext.phone()}.`);
      return;
    }

    this.inFlight.add(key);
    callbacks.setSubmitting(true);

    // Static site: store the enquiry in Firestore so it shows up in /hub.
    if (firebaseConfigured()) {
      try {
        await this.leads.save(
          leadFromEnquiry({
            type: enquiry.type,
            subject: enquiry.subject,
            payload: enquiry.payload,
            vehicleId: enquiry.vehicleId,
            body: enquiry.mailtoBody,
            page: window.location.pathname,
          }),
        );
        // Staff devices with alerts on hear about it straight away.
        this.alerts.pingStaff(enquiry.type);
        callbacks.onSuccess();
      } catch {
        this.fallbackToEmail(enquiry, callbacks);
      } finally {
        this.inFlight.delete(key);
        callbacks.setSubmitting(false);
      }
      return;
    }

    try {
      await firstValueFrom(
        this.api.submitEnquiry({
          type: enquiry.type,
          subject: enquiry.subject,
          payload: enquiry.payload,
          vehicleId: enquiry.vehicleId,
        }),
      );
      callbacks.onSuccess();
    } catch {
      this.fallbackToEmail(enquiry, callbacks);
    } finally {
      this.inFlight.delete(key);
      callbacks.setSubmitting(false);
    }
  }

  /** Last resort: open the customer's email app with the enquiry filled in. */
  private fallbackToEmail(
    enquiry: PlatformEnquiryPayload,
    callbacks: { onSuccess: () => void; onError: (message: string) => void },
  ): void {
    const email = this.dealerContext.salesEmail();
    if (email) {
      openSalesEnquiryEmail(enquiry.mailtoSubject, enquiry.mailtoBody, email);
      callbacks.onSuccess();
    } else {
      callbacks.onError('Could not send enquiry. Please call the dealership.');
    }
  }
}
