/**
 * Postcode lookup utility for pollingdata.uk
 * Uses the free, open-source Postcodes.io API without paid keys.
 */

export interface PostcodeLookupResult {
  postcode: string;
  constituency: string;
  constituencySlug: string;
  ward: string;
  wardSlug: string;
  adminDistrict: string;
  adminDistrictSlug: string;
}

/**
 * Checks whether an input string matches standard UK postcode formatting.
 */
export function isUkPostcode(input: string): boolean {
  if (!input || typeof input !== "string") return false;
  const trimmed = input.trim();
  return /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(trimmed);
}

/**
 * Generates URL-safe slugs matching the repo's exact constituency and local borough/ward slug formats.
 */
export function slugify(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Looks up a UK postcode via Postcodes.io and returns normalized constituency and ward slugs.
 */
export async function lookupPostcode(rawInput: string): Promise<PostcodeLookupResult | null> {
  if (!rawInput || !isUkPostcode(rawInput)) {
    return null;
  }

  const clean = rawInput.replace(/\s+/g, "").toUpperCase();

  try {
    const res = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(clean)}`);
    if (!res.ok) {
      return null;
    }

    const data = await res.json();
    if (!data || data.status !== 200 || !data.result) {
      return null;
    }

    const r = data.result;
    const constituency = (r.parliamentary_constituency_2024 || r.parliamentary_constituency || "").trim();
    const ward = (r.admin_ward || "").trim();
    const adminDistrict = (r.admin_district || "").trim();

    if (!constituency && !ward) {
      return null;
    }

    return {
      postcode: r.postcode || rawInput.trim().toUpperCase(),
      constituency,
      constituencySlug: slugify(constituency),
      ward,
      wardSlug: slugify(ward),
      adminDistrict,
      adminDistrictSlug: slugify(adminDistrict)
    };
  } catch (err) {
    console.error("lookupPostcode error:", err);
    return null;
  }
}
