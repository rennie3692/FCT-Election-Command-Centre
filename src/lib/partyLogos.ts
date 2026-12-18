/**
 * Verified official INEC political party logo assets bundled in /public/party-logos/.
 * Sourced directly from INEC's official registered political parties portal:
 * https://www.inecnigeria.org/parties
 *
 * Only verified raster emblems (.png, .jpg) are included. Any party without a
 * verified entry cleanly falls back to its party abbreviation badge.
 */
export const OFFICIAL_INEC_PARTY_LOGOS: Readonly<Record<string, string>> = {
  A: '/party-logos/a.jpg',
  AA: '/party-logos/aa.jpg',
  AAC: '/party-logos/aac.jpg',
  ADC: '/party-logos/adc.jpg',
  ADP: '/party-logos/adp.png',
  APC: '/party-logos/apc.jpg',
  APGA: '/party-logos/apga.jpg',
  APM: '/party-logos/apm.jpg',
  APP: '/party-logos/app.png',
  BP: '/party-logos/bp.jpg',
  DLA: '/party-logos/dla.jpg',
  LP: '/party-logos/lp.jpg',
  NDC: '/party-logos/ndc.jpg',
  NDP: '/party-logos/ndp.jpg',
  NNPP: '/party-logos/nnpp.jpg',
  NRM: '/party-logos/nrm.png',
  PDP: '/party-logos/pdp.png',
  PRP: '/party-logos/prp.png',
  SDP: '/party-logos/sdp.png',
  YPP: '/party-logos/ypp.jpg',
  ZLP: '/party-logos/zlp.jpg',
};

const SAFE_LOCAL_LOGO_REGEX = /^\/party-logos\/[a-z0-9_-]+\.(png|jpe?g|webp)$/i;

export function getOfficialPartyLogoPath(abbreviation: string | null | undefined): string | null {
  if (!abbreviation) return null;
  return OFFICIAL_INEC_PARTY_LOGOS[abbreviation.trim().toUpperCase()] ?? null;
}

export function isSafeLocalPartyLogoPath(value: string): boolean {
  return SAFE_LOCAL_LOGO_REGEX.test(value.trim());
}
