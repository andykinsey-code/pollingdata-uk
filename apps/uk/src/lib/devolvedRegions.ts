import fs from "node:fs";
import { formatCouncilName } from "../utils/formatCouncilName";

export interface MayoralCombinedAuthority {
  slug: string;
  name: string;
  authorityName: string;
  authorityShort: string;
  region: string;
  established: number;
  mayor: {
    name: string;
    party: string;
    partyCode: string;
    title: string;
    firstElected: number;
    lastElected: number;
    nextElection: string;
    notes?: string;
  };
  powers: string[];
  boroughSlugs: string[];
}

export const DEVOLVED_REGIONS: MayoralCombinedAuthority[] = [
  {
    slug: "greater-manchester",
    name: "Greater Manchester",
    authorityName: "Greater Manchester Combined Authority",
    authorityShort: "GMCA",
    region: "North West",
    established: 2011,
    mayor: {
      name: "Bev Craig",
      party: "Labour & Co-operative",
      partyCode: "LAB",
      title: "Mayor of Greater Manchester",
      firstElected: 2026,
      lastElected: 2026,
      nextElection: "May 2028",
      notes: "Elected at by-election in July 2026 after Andy Burnham was elected MP for Makerfield",
    },
    powers: [
      "Transport (Bee Network bus franchising, Metrolink tram network, active travel)",
      "Policing and Fire (holding Greater Manchester Police & Fire Service to account)",
      "Spatial Development Strategy and strategic housing investment",
      "Adult Education Budget and regional workforce skills",
      "Trailblazer single departmental capital funding settlement",
    ],
    boroughSlugs: [
      "bolton",
      "bury",
      "manchester",
      "oldham",
      "rochdale",
      "salford",
      "stockport",
      "tameside",
      "trafford",
      "wigan",
    ],
  },
  {
    slug: "liverpool-city-region",
    name: "Liverpool City Region",
    authorityName: "Liverpool City Region Combined Authority",
    authorityShort: "LCRCA",
    region: "North West",
    established: 2014,
    mayor: {
      name: "Steve Rotheram",
      party: "Labour",
      partyCode: "LAB",
      title: "Metro Mayor of Liverpool City Region",
      firstElected: 2017,
      lastElected: 2024,
      nextElection: "May 2028",
    },
    powers: [
      "Transport (Merseyrail network, public bus franchising, Mersey Ferries & Tunnels)",
      "Economic Development and Freeport international trade hub",
      "Spatial Development Strategy and brownfield housing fund",
      "Adult Education Budget and life sciences innovation",
      "Devolved capital investment and infrastructure planning",
    ],
    boroughSlugs: [
      "halton",
      "knowsley",
      "liverpool",
      "sefton",
      "st-helens",
      "wirral",
    ],
  },
  {
    slug: "west-midlands",
    name: "West Midlands",
    authorityName: "West Midlands Combined Authority",
    authorityShort: "WMCA",
    region: "West Midlands",
    established: 2016,
    mayor: {
      name: "Richard Parker",
      party: "Labour",
      partyCode: "LAB",
      title: "Mayor of the West Midlands",
      firstElected: 2024,
      lastElected: 2024,
      nextElection: "May 2028",
    },
    powers: [
      "Transport for West Midlands (bus franchising, West Midlands Metro tram expansion)",
      "Brownfield housing delivery and spatial land investment",
      "Adult Education Budget and advanced manufacturing skills",
      "Trailblazer devolution agreement and fiscal flexibility",
    ],
    boroughSlugs: [
      "birmingham",
      "coventry",
      "dudley",
      "sandwell",
      "solihull",
      "walsall",
      "wolverhampton",
    ],
  },
  {
    slug: "west-yorkshire",
    name: "West Yorkshire",
    authorityName: "West Yorkshire Combined Authority",
    authorityShort: "WYCA",
    region: "Yorkshire and The Humber",
    established: 2014,
    mayor: {
      name: "Tracy Brabin",
      party: "Labour",
      partyCode: "LAB",
      title: "Mayor of West Yorkshire",
      firstElected: 2021,
      lastElected: 2024,
      nextElection: "May 2028",
    },
    powers: [
      "Regional transport (bus franchising, West Yorkshire Mass Transit development)",
      "Policing and Crime Commissioner functions for West Yorkshire Police",
      "Housing regeneration and green infrastructure investment",
      "Adult Education Budget and creative industries development",
    ],
    boroughSlugs: [
      "bradford",
      "calderdale",
      "kirklees",
      "leeds",
      "wakefield",
    ],
  },
  {
    slug: "south-yorkshire",
    name: "South Yorkshire",
    authorityName: "South Yorkshire Mayoral Combined Authority",
    authorityShort: "SYMCA",
    region: "Yorkshire and The Humber",
    established: 2014,
    mayor: {
      name: "Oliver Coppard",
      party: "Labour",
      partyCode: "LAB",
      title: "Mayor of South Yorkshire",
      firstElected: 2022,
      lastElected: 2024,
      nextElection: "May 2028",
    },
    powers: [
      "Public transit (South Yorkshire Supertram municipal ownership, bus network)",
      "Policing and Crime Commissioner oversight integration",
      "Economic regeneration and South Yorkshire Investment Zone",
      "Adult skills and vocational education",
    ],
    boroughSlugs: [
      "barnsley",
      "doncaster",
      "rotherham",
      "sheffield",
    ],
  },
  {
    slug: "north-east",
    name: "North East",
    authorityName: "North East Mayoral Combined Authority",
    authorityShort: "NEMCA",
    region: "North East",
    established: 2024,
    mayor: {
      name: "Kim McGuinness",
      party: "Labour",
      partyCode: "LAB",
      title: "North East Mayor",
      firstElected: 2024,
      lastElected: 2024,
      nextElection: "May 2028",
    },
    powers: [
      "Integrated regional transit (Tyne and Wear Metro, bus franchising partnership)",
      "Strategic economic investment and clean energy transition",
      "Devolved housing, brownfield land, and skills funding",
    ],
    boroughSlugs: [
      "county-durham",
      "gateshead",
      "newcastle-upon-tyne",
      "north-tyneside",
      "northumberland",
      "south-tyneside",
      "sunderland",
    ],
  },
  {
    slug: "tees-valley",
    name: "Tees Valley",
    authorityName: "Tees Valley Combined Authority",
    authorityShort: "TVCA",
    region: "North East",
    established: 2016,
    mayor: {
      name: "Ben Houchen",
      party: "Conservative",
      partyCode: "CON",
      title: "Tees Valley Mayor",
      firstElected: 2017,
      lastElected: 2024,
      nextElection: "May 2028",
    },
    powers: [
      "Teesside International Airport ownership and operations",
      "Teesside Freeport and industrial clean-tech investment",
      "Adult Education Budget and regional transport connectivity",
    ],
    boroughSlugs: [
      "darlington",
      "hartlepool",
      "middlesbrough",
      "redcar-and-cleveland",
      "stockton-on-tees",
    ],
  },
  {
    slug: "york-and-north-yorkshire",
    name: "York and North Yorkshire",
    authorityName: "York and North Yorkshire Combined Authority",
    authorityShort: "YNYCA",
    region: "Yorkshire and The Humber",
    established: 2024,
    mayor: {
      name: "David Skaith",
      party: "Labour",
      partyCode: "LAB",
      title: "Mayor of York and North Yorkshire",
      firstElected: 2024,
      lastElected: 2024,
      nextElection: "May 2028",
    },
    powers: [
      "Net Zero and bioeconomy innovation fund",
      "Housing and spatial investment strategy",
      "Police, Fire and Crime Commissioner oversight functions",
    ],
    boroughSlugs: [
      "north-yorkshire",
      "york",
    ],
  },
  {
    slug: "west-of-england",
    name: "West of England",
    authorityName: "West of England Combined Authority",
    authorityShort: "WECA",
    region: "South West",
    established: 2017,
    mayor: {
      name: "Dan Norris",
      party: "Labour",
      partyCode: "LAB",
      title: "Mayor of the West of England",
      firstElected: 2021,
      lastElected: 2021,
      nextElection: "May 2028",
    },
    powers: [
      "Regional bus network and WESTlink demand-responsive transit",
      "Adult Education Budget and green skills academy",
      "Spatial development and infrastructure strategy",
    ],
    boroughSlugs: [
      "bath-and-north-east-somerset",
      "bristol-city-of",
      "south-gloucestershire",
    ],
  },
  {
    slug: "greater-london",
    name: "Greater London",
    authorityName: "Greater London Authority",
    authorityShort: "GLA",
    region: "London",
    established: 2000,
    mayor: {
      name: "Sadiq Khan",
      party: "Labour",
      partyCode: "LAB",
      title: "Mayor of London",
      firstElected: 2016,
      lastElected: 2024,
      nextElection: "May 2028",
    },
    powers: [
      "Transport for London (TfL: London Underground, Elizabeth Line, buses, Overground, congestion charge)",
      "Policing and Crime (holding the Metropolitan Police Service to account via MOPAC)",
      "London Fire Brigade strategic direction and oversight",
      "Statutory London Plan (spatial development and housing targets across all 33 authorities)",
      "Devolved adult skills budget and Olympic legacy economic development",
    ],
    boroughSlugs: [
      "barking-and-dagenham",
      "barnet",
      "bexley",
      "brent",
      "bromley",
      "camden",
      "city-of-london",
      "croydon",
      "ealing",
      "enfield",
      "greenwich",
      "hackney",
      "hammersmith-and-fulham",
      "haringey",
      "harrow",
      "havering",
      "hillingdon",
      "hounslow",
      "islington",
      "kensington-and-chelsea",
      "kingston-upon-thames",
      "lambeth",
      "lewisham",
      "merton",
      "newham",
      "redbridge",
      "richmond-upon-thames",
      "southwark",
      "sutton",
      "tower-hamlets",
      "waltham-forest",
      "wandsworth",
      "westminster",
    ],
  },
  {
    slug: "east-midlands",
    name: "East Midlands",
    authorityName: "East Midlands Combined County Authority",
    authorityShort: "EMCCA",
    region: "East Midlands",
    established: 2024,
    mayor: {
      name: "Claire Ward",
      party: "Labour",
      partyCode: "LAB",
      title: "Mayor of the East Midlands",
      firstElected: 2024,
      lastElected: 2024,
      nextElection: "May 2028",
    },
    powers: [
      "Devolved regional transport network and prospective bus franchising",
      "Strategic economic development and clean tech manufacturing",
      "Devolved adult education and vocational skills funding",
      "Brownfield housing regeneration and infrastructure delivery",
    ],
    boroughSlugs: [
      "amber-valley",
      "ashfield",
      "bassetlaw",
      "bolsover",
      "broxtowe",
      "chesterfield",
      "derby",
      "derbyshire-dales",
      "erewash",
      "gedling",
      "high-peak",
      "mansfield",
      "newark-and-sherwood",
      "north-east-derbyshire",
      "nottingham",
      "rushcliffe",
      "south-derbyshire",
    ],
  },
];

/**
 * Synchronises live mayor details directly from constituent constituency context stores
 * to guarantee that mayoral incumbents are always dynamically up to date with repository data.
 */
function syncLiveMayor(reg: MayoralCombinedAuthority, bySlug: Map<string, any>) {
  for (const bSlug of reg.boroughSlugs) {
    const b = bySlug.get(bSlug);
    if (!b || !b.constituencies) continue;
    for (const c of b.constituencies) {
      if (!c || !c.slug) continue;
      const ctxPath = `../../data/output/context/${c.slug}.json`;
      if (fs.existsSync(ctxPath)) {
        try {
          const ctx = JSON.parse(fs.readFileSync(ctxPath, "utf8"));
          if (ctx.mayor && ctx.mayor.name) {
            reg.mayor.name = ctx.mayor.name;
            if (ctx.mayor.title) reg.mayor.title = ctx.mayor.title;
            if (ctx.mayor.party) {
              reg.mayor.party = ctx.mayor.party;
              const norm = (ctx.mayor.party || "").toUpperCase();
              if (norm.includes("LAB")) reg.mayor.partyCode = "LAB";
              else if (norm.includes("CON")) reg.mayor.partyCode = "CON";
              else if (norm.includes("LIB") || norm.includes("LD")) reg.mayor.partyCode = "LD";
              else if (norm.includes("GREEN") || norm.includes("GRN")) reg.mayor.partyCode = "GRN";
              else if (norm.includes("REF")) reg.mayor.partyCode = "REF";
            }
            return;
          }
        } catch {
          // ignore error
        }
      }
    }
  }
}

function ensureMayorsUpToDate() {
  const bDataPath = "../../data/output/local/boroughs.json";
  if (fs.existsSync(bDataPath)) {
    try {
      const bData = JSON.parse(fs.readFileSync(bDataPath, "utf8")).boroughs || [];
      const bySlug = new Map(bData.map((b: any) => [b.borough_slug, b]));
      for (const reg of DEVOLVED_REGIONS) {
        syncLiveMayor(reg, bySlug);
      }
    } catch {
      // ignore error
    }
  }
}

export function getAllDevolvedRegions() {
  ensureMayorsUpToDate();
  return DEVOLVED_REGIONS;
}

export function getDevolvedRegionBySlug(slug: string) {
  ensureMayorsUpToDate();
  return DEVOLVED_REGIONS.find((r) => r.slug === slug) || null;
}

export function getDevolvedRegionForBorough(boroughSlug: string) {
  ensureMayorsUpToDate();
  return DEVOLVED_REGIONS.find((r) => r.boroughSlugs.includes(boroughSlug)) || null;
}

/**
 * Aggregates live borough data for a devolved mayoral combined authority
 */
export function loadDevolvedRegionData(region: MayoralCombinedAuthority) {
  const bDataPath = "../../data/output/local/boroughs.json";
  const bData = fs.existsSync(bDataPath)
    ? JSON.parse(fs.readFileSync(bDataPath, "utf8")).boroughs || []
    : [];
  const bySlug = new Map(bData.map((b: any) => [b.borough_slug, b]));

  const constituentBoroughs = region.boroughSlugs
    .map((slug) => bySlug.get(slug))
    .filter(Boolean);

  const totalPopulation = constituentBoroughs.reduce((sum, b) => sum + (b.population || 0), 0);
  const totalVoters = constituentBoroughs.reduce((sum, b) => sum + (b.total_voters || 0), 0);
  const totalWards = constituentBoroughs.reduce((sum, b) => sum + (b.ward_count || 0), 0);

  // Aggregate 2024 GE votes
  const geVotesMap: Record<string, number> = {};
  constituentBoroughs.forEach((b) => {
    Object.entries(b.ge_2024_votes || {}).forEach(([party, votes]: [string, any]) => {
      geVotesMap[party] = (geVotesMap[party] || 0) + (Number(votes) || 0);
    });
  });
  const totalGeVotes = Object.values(geVotesMap).reduce((a, b) => a + b, 0);
  const geShares = Object.fromEntries(
    Object.entries(geVotesMap)
      .map(([p, v]) => [p, Number(((v / (totalGeVotes || 1)) * 100).toFixed(1))])
      .sort((a, b) => b[1] - a[1])
  );

  // Aggregate 2027/2028 projected shares weighted by borough electorate
  const projVotesMap: Record<string, number> = {};
  constituentBoroughs.forEach((b) => {
    const weight = b.total_voters || b.population || 10000;
    const shares = b.may5_projection?.shares || b.ge_2024_shares || {};
    Object.entries(shares).forEach(([party, share]: [string, any]) => {
      projVotesMap[party] = (projVotesMap[party] || 0) + (Number(share) * weight);
    });
  });
  const totalProjWeight = Object.values(projVotesMap).reduce((a, b) => a + b, 0);
  const projShares = Object.fromEntries(
    Object.entries(projVotesMap)
      .map(([p, v]) => [p, Number(((v / (totalProjWeight || 1)) * 100).toFixed(1))])
      .sort((a, b) => b[1] - a[1])
  );

  // Collect unique Westminster constituencies
  const constituencyMap = new Map<string, { name: string; slug: string }>();
  constituentBoroughs.forEach((b) => {
    (b.constituencies || []).forEach((c: any) => {
      if (c && c.name && !constituencyMap.has(c.slug || c.name)) {
        constituencyMap.set(c.slug || c.name, { name: c.name, slug: c.slug });
      }
    });
  });
  const overlappingConstituencies = Array.from(constituencyMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  // Constituent borough summaries with normalised names
  const boroughSummaries = constituentBoroughs.map((b) => {
    const history = b.council_history || [];
    const control = history[0] || null;
    const may5 = Object.entries(b.may5_projection?.shares || {}).sort((a: any, b: any) => b[1] - a[1]);
    return {
      slug: b.borough_slug,
      name: formatCouncilName(b.borough_name),
      rawName: b.borough_name,
      population: b.population || 0,
      voters: b.total_voters || 0,
      wardCount: b.ward_count || 0,
      control: control?.majority || "NOC",
      totalSeats: control?.total || 0,
      projectedLeader: may5[0]?.[0] || "OTH",
      projectedShare: may5[0]?.[1] ?? null,
    };
  });

  return {
    region,
    constituentBoroughs,
    boroughSummaries,
    totalPopulation,
    totalVoters,
    totalWards,
    totalGeVotes,
    geShares,
    projShares,
    overlappingConstituencies,
  };
}
