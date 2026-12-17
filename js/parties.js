export const PARTIES = ["LAB", "CON", "REF", "LD", "GRN", "SNP", "PC", "OTH"];

export const PARTY_META = {
  LAB: { name: "Labour", shortName: "Labour", color: "#dc2626" },
  CON: { name: "Conservative", pluralName: "Conservatives", shortName: "Conservatives", color: "#1d4ed8" },
  REF: { name: "Reform UK", shortName: "Reform UK", color: "#06b6d4" },
  LD:  { name: "Liberal Democrats", shortName: "Lib Dems", color: "#f59e0b" },
  GRN: { name: "Green", pluralName: "Green Party", shortName: "Greens", color: "#059669" },
  SNP: { name: "SNP", shortName: "SNP", color: "#eab308" },
  PC:  { name: "Plaid Cymru", shortName: "Plaid Cymru", color: "#15803d" },
  OTH: { name: "Others", shortName: "Others", color: "#64748b" }
};

export const PARTY_NAMES = Object.fromEntries(PARTIES.map(p => [p, PARTY_META[p].name]));
export const PARTY_SHORT_NAMES = Object.fromEntries(PARTIES.map(p => [p, PARTY_META[p].shortName]));
export const PARTY_COLORS = Object.fromEntries(PARTIES.map(p => [p, PARTY_META[p].color]));

export const NAT_2024 = {
  LAB: 33.7, CON: 23.7, REF: 14.3, LD: 12.2,
  GRN: 6.4, SNP: 2.5, PC: 0.7, OTH: 6.5
};

export function escHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

export function escXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function foldAscii(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function normName(str) {
  return String(str || "")
    .toLowerCase()
    .trim()
    .replace(/&/g, "and")
    .replace(/,/g, "")
    .replace(/'/g, "")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ");
}

export function badge(party) {
  const code = PARTIES.includes(party) ? party : "OTH";
  return `<span class="party-badge party-${code}">${code}</span>`;
}
