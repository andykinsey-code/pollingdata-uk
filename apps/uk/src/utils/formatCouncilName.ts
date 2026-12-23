/**
 * Normalises ONS local authority display names by detecting and reordering
 * comma-inverted suffixes (e.g. "Bristol, City of" -> "City of Bristol").
 * 
 * Preserves non-inverted compound names such as "Bournemouth, Christchurch and Poole"
 * and does not alter underlying data keys or URL slugs.
 */
export function formatCouncilName(rawName?: string | null): string {
  if (!rawName) return "";
  const name = rawName.trim();

  const suffixMatch = name.match(/^(.*),\s*(City of|County of|Royal Borough of|Borough of|London Borough of|District of)$/i);
  if (suffixMatch) {
    const base = suffixMatch[1].trim();
    const prefixRaw = suffixMatch[2].trim();
    const prefix = prefixRaw
      .replace(/city of/i, "City of")
      .replace(/county of/i, "County of")
      .replace(/royal borough of/i, "Royal Borough of")
      .replace(/borough of/i, "Borough of")
      .replace(/london borough of/i, "London Borough of")
      .replace(/district of/i, "District of");
    return `${prefix} ${base}`;
  }

  return name;
}

export default formatCouncilName;
