import type { SiteConfig } from "@pollingdata/schema";

export const ukSiteConfig: SiteConfig = {
  countryCode: "UK",
  locale: "en-GB",
  timezone: "Europe/London",
  domain: "pollingdata.uk",
  siteUrl: "https://pollingdata.uk",
  brandPrefix: "PollingData",
  brandTld: ".uk",
  tagline: "Next UK General Election Projections (If Held Today) • All 650 Constituencies & 1964–Present Archive",
  description:
    "Independent projections for the next UK General Election (assuming an election were held today) across all 650 Westminster seats, demographic crosstabs, MP activity, and General Election results (1964–present).",
  licenseName: "CC BY 4.0",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  accreditationBody: "British Polling Council (BPC)",
  chamberName: "House of Commons",
  unitLabelSingular: "Constituency",
  unitLabelPlural: "Constituencies",
  representativeTitle: "MP",
  totalSeats: 650,
  majorityThreshold: 326,
  baselineYear: 2024,
  defaultModel: "COMBO",
  baselineShares: {
    LAB: 33.7, CON: 23.7, REF: 14.3, LD: 12.2,
    GRN: 6.4, SNP: 2.5, PC: 0.7, OTH: 6.5
  },
  parties: [
    { code: "LAB", name: "Labour", shortName: "Labour", color: "#dc2626" },
    { code: "CON", name: "Conservative", pluralName: "Conservatives", shortName: "Conservatives", color: "#1d4ed8" },
    { code: "REF", name: "Reform UK", shortName: "Reform UK", color: "#06b6d4" },
    { code: "LD",  name: "Liberal Democrats", shortName: "Lib Dems", color: "#f59e0b" },
    { code: "GRN", name: "Green", pluralName: "Green Party", shortName: "Greens", color: "#059669" },
    { code: "SNP", name: "SNP", shortName: "SNP", color: "#eab308", textColor: "#0f172a" },
    { code: "PC",  name: "Plaid Cymru", shortName: "Plaid Cymru", color: "#15803d" },
    { code: "OTH", name: "Others", shortName: "Others", color: "#64748b" }
  ],
  models: [
    { key: "UNS", label: "Uniform National Swing", shortLabel: "Uniform (UNS)", description: "Applies national vote shifts uniformly to each seat's 2024 baseline." },
    { key: "RPS", label: "Regional Proportional Swing", shortLabel: "Regional (RPS)", description: "Scales gains and losses proportionally within UK nations and regions." },
    { key: "DEM", label: "Demographic / MRP-Lite", shortLabel: "Demographic (DEM)", description: "Adjusts swings by local structural indicators (education, 2016 Brexit, incumbency)." },
    { key: "COMBO", label: "Combo Consensus (All Models)", shortLabel: "Combo Consensus", description: "Blends UNS, RPS, and DEM with min–max confidence ranges." }
  ],
  nav: [
    { key: "home", href: "/", label: "National Predictions" },
    { key: "local", href: "/local", label: "Local Predictions" },
    { key: "simulator", href: "/simulator", label: "Seat Predictor" },
    {
      key: "breakdown",
      href: "/voter-breakdown",
      label: "Breakdown",
      children: [
        { key: "voter-breakdown", href: "/voter-breakdown", label: "Voter Breakdown" },
        { key: "party", href: "/party", label: "Parties" },
        { key: "maps", href: "/maps", label: "Maps" },
      ],
    },
  ],
  pollsters: [
    { name: "YouGov", query: "YouGov", logo: "/images/pollsters/yougov.png" },
    { name: "Opinium", query: "Opinium", logo: "/images/pollsters/opinium.png" },
    { name: "More in Common", query: "More in Common", logo: "/images/pollsters/more-in-common.svg" },
    { name: "Savanta", query: "Savanta", logo: "/images/pollsters/savanta.png" },
    { name: "Survation", query: "Survation", logo: "/images/pollsters/survation.png" },
    { name: "Ipsos UK", query: "Ipsos", logo: "/images/pollsters/ipsos.svg" },
    { name: "BMG Research", query: "BMG Research", logo: "/images/pollsters/bmg.png" },
    { name: "Focaldata", query: "Focaldata", logo: "/images/pollsters/focaldata.png" },
    { name: "Techne UK", query: "Techne", logo: "/images/pollsters/techne.png" },
    { name: "Find Out Now", query: "Find Out Now", logo: "/images/pollsters/find-out-now.png" },
    { name: "Deltapoll", query: "Deltapoll", logo: "/images/pollsters/deltapoll.png" },
    { name: "JL Partners", query: "JL Partners", logo: "/images/pollsters/jl-partners.png" }
  ],
  spotlightSlugs: [
    "clacton", "holborn-and-st-pancras", "richmond-and-northallerton",
    "kingston-and-surbiton", "bristol-central", "worsley-and-eccles",
    "ashfield", "boston-and-skegness", "aberdeen-north", "ynys-môn"
  ]
};
