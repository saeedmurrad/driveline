import type { BusinessInfo } from '../models/contact.model';
import { whatsAppDigits } from '../services/dealer-context.service';

/** Id of the home page's dealer JSON-LD script in <head>. */
export const DEALER_SCHEMA_ID = 'dealer-schema-jsonld';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * schema.org AutoDealer for the home page, built from the dealer's own details (name, address,
 * phone, opening hours, real social profiles). No geo or rating: we hold no checked coordinates,
 * and Google ignores a business's ratings of itself.
 */
export function dealerSchema(b: BusinessInfo, name: string, baseUrl: string): Record<string, unknown> {
  const url = baseUrl ? `${baseUrl.replace(/\/$/, '')}/` : undefined;
  const phone = whatsAppDigits(b.phone);
  const sameAs = Object.values(b.social ?? {}).filter((s): s is string => !!s && /^https?:\/\//.test(s));
  return {
    '@context': 'https://schema.org',
    '@type': 'AutoDealer',
    name,
    ...(url ? { url, '@id': `${url}#dealer`, image: `${url}hero/showroom-01-1600.webp` } : {}),
    ...(b.tagline ? { description: b.tagline } : {}),
    ...(phone ? { telephone: `+${phone}` } : {}),
    ...(b.email ? { email: b.email } : {}),
    address: {
      '@type': 'PostalAddress',
      streetAddress: [b.address.line1, b.address.line2].filter(Boolean).join(', '),
      addressLocality: b.address.town,
      ...(b.address.county ? { addressRegion: b.address.county } : {}),
      postalCode: b.address.postcode,
      addressCountry: 'GB',
    },
    openingHoursSpecification: b.openingHours
      .filter((h) => DAYS.includes(h.day) && h.open && h.close)
      .map((h) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: h.day, opens: h.open, closes: h.close })),
    ...(sameAs.length ? { sameAs } : {}),
  };
}
