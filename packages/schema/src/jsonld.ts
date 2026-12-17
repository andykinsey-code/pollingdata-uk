import type { SiteConfig } from "./config";

export function buildWebsiteJsonLd(site: SiteConfig) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: `${site.brandPrefix}${site.brandTld}`,
    url: `${site.siteUrl}/`,
    description: site.description,
    license: site.licenseUrl
  };
}

export function buildDatasetJsonLd(
  site: SiteConfig,
  opts: { name: string; description: string; url: string; spatialName?: string }
) {
  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: opts.name,
    description: opts.description,
    url: opts.url,
    license: site.licenseUrl,
    creator: { "@type": "Organization", name: `${site.brandPrefix}${site.brandTld}`, url: site.siteUrl },
    ...(opts.spatialName ? { spatialCoverage: { "@type": "Place", name: opts.spatialName } } : {})
  };
}

export function buildUnitGraphJsonLd(
  site: SiteConfig,
  opts: { name: string; region: string; description: string; canonicalUrl: string }
) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${site.siteUrl}/` },
          { "@type": "ListItem", position: 2, name: opts.name, item: opts.canonicalUrl }
        ]
      },
      {
        "@type": "Dataset",
        name: `${opts.name} ${site.countryCode} ${site.unitLabelSingular} Polling Projection & Election History`,
        description: opts.description,
        url: opts.canonicalUrl,
        license: site.licenseUrl,
        spatialCoverage: { "@type": "Place", name: `${opts.name}, ${opts.region}` }
      }
    ]
  };
}
