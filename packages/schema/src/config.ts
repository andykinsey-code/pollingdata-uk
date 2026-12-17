/**
 * Country-agnostic site configuration contract.
 * Adding a new country (e.g. pollingdata.us) only requires supplying a SiteConfig
 * in apps/<country>/src/site.config.ts and pointing to its ingested JSON datasets.
 */

export interface PartyConfig {
  code: string;
  name: string;
  shortName: string;
  pluralName?: string;
  color: string;
  textColor?: string;
}

export interface NavItem {
  key: string;
  href: string;
  label: string;
}

export interface PollsterBadge {
  name: string;
  query: string;
  logo: string;
  accreditation?: string;
}

export interface ProjectionModelMeta {
  key: string;
  label: string;
  shortLabel: string;
  description: string;
}

export interface SiteConfig {
  countryCode: string;           // e.g. "UK" | "US"
  locale: string;                // e.g. "en-GB" | "en-US"
  timezone: string;              // e.g. "Europe/London" | "America/New_York"
  domain: string;                // e.g. "pollingdata.uk"
  siteUrl: string;               // e.g. "https://pollingdata.uk"
  brandPrefix: string;           // e.g. "PollingData"
  brandTld: string;              // e.g. ".uk"
  tagline: string;
  description: string;
  licenseName: string;
  licenseUrl: string;
  accreditationBody: string;     // e.g. "British Polling Council (BPC)"
  chamberName: string;           // e.g. "House of Commons" | "House of Representatives"
  unitLabelSingular: string;     // e.g. "Constituency" | "District"
  unitLabelPlural: string;       // e.g. "Constituencies" | "Districts"
  representativeTitle: string;   // e.g. "MP" | "Representative"
  totalSeats: number;            // e.g. 650 | 435
  majorityThreshold: number;     // e.g. 326 | 218
  baselineYear: number;          // e.g. 2024
  parties: readonly PartyConfig[];
  baselineShares: Record<string, number>;
  models: readonly ProjectionModelMeta[];
  defaultModel: string;
  nav: readonly NavItem[];
  pollsters: readonly PollsterBadge[];
  spotlightSlugs: readonly string[];
}
