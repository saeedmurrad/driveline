import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HubAdminService } from '../../../services/hub-admin.service';

/** Hub: short how-to guides for the everyday jobs. */
@Component({
  selector: 'app-hub-help',
  imports: [RouterLink],
  template: `
    <div class="mx-auto max-w-3xl">
      <h1 class="mb-1 text-xl font-bold">Help</h1>
      <p class="mb-4 text-sm text-stone-600">The everyday jobs, step by step. Everything works on your phone.</p>

      <div class="space-y-3">
        @if (hub.dealer()) {
          <details class="group rounded-2xl bg-white ring-1 ring-stone-200" open>
            <summary class="cursor-pointer list-none p-4 font-semibold marker:hidden sm:p-5">Add a car</summary>
            <ol class="list-decimal space-y-2 px-4 pb-4 pl-9 text-sm leading-relaxed text-stone-700 sm:px-5 sm:pb-5 sm:pl-10">
              <li>Open <a routerLink="/hub/stock" class="font-semibold text-rose-700 underline">Stock</a> and tap <strong>Add a vehicle</strong>.</li>
              <li>Type the registration and tap <strong>Look up</strong>. Make, model, year, fuel, colour, engine and MOT date are filled in from the official records. Check them.</li>
              <li>Fill in the price and mileage, and anything else you know.</li>
              <li>Tap <strong>Add photos</strong> and pick as many as you like. The first photo is the main one; use the arrows or <strong>Main</strong> to change it.</li>
              <li>Write a description, and list the features one per line.</li>
              <li>Leave the status as <strong>On sale</strong> and tap <strong>Save</strong>. The car is on your website straight away. Choose <strong>Draft</strong> if it is not ready to show yet.</li>
            </ol>
          </details>

          <details class="group rounded-2xl bg-white ring-1 ring-stone-200">
            <summary class="cursor-pointer list-none p-4 font-semibold marker:hidden sm:p-5">Change a price</summary>
            <ol class="list-decimal space-y-2 px-4 pb-4 pl-9 text-sm leading-relaxed text-stone-700 sm:px-5 sm:pb-5 sm:pl-10">
              <li>Open <a routerLink="/hub/stock" class="font-semibold text-rose-700 underline">Stock</a> and find the car. The search box takes a make, model or registration.</li>
              <li>Tap <strong>Edit</strong>, type the new price, then tap <strong>Save</strong>.</li>
            </ol>
          </details>

          <details class="group rounded-2xl bg-white ring-1 ring-stone-200">
            <summary class="cursor-pointer list-none p-4 font-semibold marker:hidden sm:p-5">Mark a car as sold</summary>
            <ol class="list-decimal space-y-2 px-4 pb-4 pl-9 text-sm leading-relaxed text-stone-700 sm:px-5 sm:pb-5 sm:pl-10">
              <li>Open <a routerLink="/hub/stock" class="font-semibold text-rose-700 underline">Stock</a> and tap <strong>Mark as sold</strong> on the car. That is all.</li>
              <li>Tapped the wrong car? Tap <strong>Undo</strong> in the green message, or find it under <strong>Sold</strong> and tap <strong>Put on sale</strong>.</li>
              <li>A sold car frees a place on your plan for the next one.</li>
            </ol>
          </details>

          <details class="group rounded-2xl bg-white ring-1 ring-stone-200">
            <summary class="cursor-pointer list-none p-4 font-semibold marker:hidden sm:p-5">Change your website details</summary>
            <ol class="list-decimal space-y-2 px-4 pb-4 pl-9 text-sm leading-relaxed text-stone-700 sm:px-5 sm:pb-5 sm:pl-10">
              <li>Open <a routerLink="/hub/site" class="font-semibold text-rose-700 underline">Website</a>.</li>
              <li>Change what you need: name, logo, colour and design, phone, WhatsApp, email, address, opening hours, social links, home page text, finance and warranty wording, and reviews.</li>
              <li>Tap <strong>Save changes</strong> at the bottom. Your website updates straight away.</li>
            </ol>
          </details>

          <details class="group rounded-2xl bg-white ring-1 ring-stone-200">
            <summary class="cursor-pointer list-none p-4 font-semibold marker:hidden sm:p-5">How many cars can I list?</summary>
            <p class="px-4 pb-4 text-sm leading-relaxed text-stone-700 sm:px-5 sm:pb-5">
              The Stock screen shows how many cars you have on sale and how many your plan allows. Cars on sale and reserved cars count; sold cars and drafts do not.
              When you reach the limit, new cars are saved as drafts until you mark one as sold. To list more, ask SNA Tech about the next plan.
            </p>
          </details>
        }

        <details class="group rounded-2xl bg-white ring-1 ring-stone-200" [attr.open]="hub.dealer() ? null : ''">
          <summary class="cursor-pointer list-none p-4 font-semibold marker:hidden sm:p-5">Answer an enquiry</summary>
          <ol class="list-decimal space-y-2 px-4 pb-4 pl-9 text-sm leading-relaxed text-stone-700 sm:px-5 sm:pb-5 sm:pl-10">
            <li>Open <a routerLink="/hub" class="font-semibold text-rose-700 underline">Enquiries</a> and tap one to read it.</li>
            <li>Use <strong>Call</strong>, <strong>WhatsApp</strong> or <strong>Email</strong> to reply.</li>
            <li>Set the status (Contacted, Booked in, Sold or Lost) and add a note so everyone knows where it stands.</li>
          </ol>
        </details>

        @if (hub.isSuper()) {
          <details class="group rounded-2xl bg-white ring-1 ring-stone-200">
            <summary class="cursor-pointer list-none p-4 font-semibold marker:hidden sm:p-5">SNA Tech: set up a new dealer</summary>
            <ol class="list-decimal space-y-2 px-4 pb-4 pl-9 text-sm leading-relaxed text-stone-700 sm:px-5 sm:pb-5 sm:pl-10">
              <li>Open <a routerLink="/hub/dealers" class="font-semibold text-rose-700 underline">Dealers</a>, add the dealer with a short id and a plan, then add their web addresses.</li>
              <li>In the Firebase console, create the dealer's login under Authentication (email and password) and copy its User UID.</li>
              <li>In Firestore, add a document <code class="rounded bg-stone-100 px-1">staff/USER-UID</code> with the field <code class="rounded bg-stone-100 px-1">dealerId</code> set to the dealer's short id. That login now sees only that dealer.</li>
              <li>For an SNA Tech login, set the field <code class="rounded bg-stone-100 px-1">role</code> to <code class="rounded bg-stone-100 px-1">super</code> instead.</li>
              <li>Use the <strong>Dealer</strong> box at the top of the Hub to work on any dealer's stock, website and enquiries for them.</li>
            </ol>
          </details>
        }
      </div>

      <p class="mt-5 text-sm text-stone-500">Stuck? Contact SNA Tech and we will sort it out with you.</p>
    </div>
  `,
})
export class HubHelpComponent {
  protected readonly hub = inject(HubAdminService);
}
