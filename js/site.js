/* Shared PollingData.uk frontend runtime: party constants, swing helpers,
 * outbound UTM tagging, GTM dataLayer events, and synchronous layout components.
 */
(function () {
  "use strict";

  const PARTIES = ["LAB", "CON", "REF", "LD", "GRN", "SNP", "PC", "OTH"];

  const PARTY_META = {
    LAB: { name: "Labour", shortName: "Labour", color: "#dc2626" },
    CON: { name: "Conservative", pluralName: "Conservatives", shortName: "Conservatives", color: "#1d4ed8" },
    REF: { name: "Reform UK", shortName: "Reform UK", color: "#06b6d4" },
    LD:  { name: "Liberal Democrats", shortName: "Lib Dems", color: "#f59e0b" },
    GRN: { name: "Green", pluralName: "Green Party", shortName: "Greens", color: "#059669" },
    SNP: { name: "SNP", shortName: "SNP", color: "#eab308" },
    PC:  { name: "Plaid Cymru", shortName: "Plaid Cymru", color: "#15803d" },
    OTH: { name: "Others", shortName: "Others", color: "#64748b" }
  };

  const PARTY_NAMES = Object.fromEntries(PARTIES.map(p => [p, PARTY_META[p].name]));
  const PARTY_SHORT_NAMES = Object.fromEntries(PARTIES.map(p => [p, PARTY_META[p].shortName]));
  const PARTY_COLORS = Object.fromEntries(PARTIES.map(p => [p, PARTY_META[p].color]));

  const NAT_2024 = {
    LAB: 33.7, CON: 23.7, REF: 14.3, LD: 12.2,
    GRN: 6.4, SNP: 2.5, PC: 0.7, OTH: 6.5
  };

  function escHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[c]));
  }

  function escXml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function foldAscii(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function normName(str) {
    return String(str || "")
      .toLowerCase()
      .trim()
      .replace(/&/g, "and")
      .replace(/,/g, "")
      .replace(/'/g, "")
      .replace(/-/g, " ")
      .replace(/\s+/g, " ");
  }

  function badge(party) {
    const code = PARTIES.includes(party) ? party : "OTH";
    return `<span class="party-badge party-${code}">${code}</span>`;
  }

  function seatMatchesRegion(seat, regVal) {
    if (regVal === "England") {
      return !["Scotland", "Wales", "Northern Ireland"].includes(seat.region);
    }
    return seat.region === regVal;
  }

  function simulateSeatShares(seat, targetShares, isRightPact) {
    const out = {};
    for (const p of PARTIES) {
      const base = seat.baseline_2024?.[p] || 0;
      const natBase = NAT_2024[p] || 1;
      const natTarget = targetShares[p] ?? 0;
      const uns = Math.max(0, base + (natTarget - natBase));
      const rps = natTarget >= natBase && natBase > 0
        ? base * (natTarget / natBase)
        : base * (1 - ((natBase - natTarget) / Math.max(natBase, 1)));
      out[p] = (uns + rps) / 2;
    }
    if (isRightPact) {
      out.REF = (out.REF || 0) + (out.CON || 0);
      out.CON = 0;
    }
    const sum = PARTIES.reduce((a, p) => a + out[p], 0) || 1;
    for (const p of PARTIES) {
      out[p] = Number(((out[p] / sum) * 100).toFixed(1));
    }
    return out;
  }

  function detectPageType(pathname) {
    const p = pathname || window.location.pathname;
    if (p === "/") return "home";
    if (p.startsWith("/simulator")) return "simulator";
    if (p.startsWith("/maps")) return "maps";
    if (p.startsWith("/constituency")) return "constituency";
    if (p.startsWith("/voter-breakdown")) return "voter_breakdown";
    if (p.startsWith("/poll-archive")) return "poll_archive";
    return "other";
  }

  // ---- Shared Reusable UI Custom Elements -----------------------------------
  const NAV_ITEMS = [
    { key: "home", href: "/", label: "National Overview" },
    { key: "simulator", href: "/simulator", label: "Seat Simulator" },
    { key: "maps", href: "/maps", label: "Interactive Maps" },
    { key: "voter-breakdown", href: "/voter-breakdown", label: "Voter Breakdown" },
    { key: "poll-archive", href: "/poll-archive", label: "Poll Archive" }
  ];

  const MODEL_OPTIONS_HTML = `
    <option value="COMBO" selected>Combo Consensus (All Models)</option>
    <option value="RPS">Regional Proportional Swing</option>
    <option value="DEM">Demographic / MRP-Lite</option>
    <option value="UNS">Uniform National Swing</option>
  `;

  const POLLSTERS = [
    ["YouGov", "yougov.svg", "YouGov"],
    ["Opinium", "opinium.svg", "Opinium"],
    ["More in Common", "more-in-common.svg", "More in Common"],
    ["Savanta", "savanta.svg", "Savanta"],
    ["Survation", "survation.svg", "Survation"],
    ["Ipsos", "ipsos.svg", "Ipsos UK"],
    ["BMG", "bmg.svg", "BMG Research"],
    ["Focaldata", "focaldata.svg", "Focaldata"],
    ["Techne", "techne.svg", "Techne UK"],
    ["Find Out Now", "find-out-now.svg", "Find Out Now"],
    ["Deltapoll", "deltapoll.svg", "Deltapoll"],
    ["JL Partners", "jl-partners.svg", "JL Partners"]
  ];

  if (window.customElements) {
    if (!customElements.get("pd-brand-nav")) {
      customElements.define("pd-brand-nav", class extends HTMLElement {
        connectedCallback() {
          if (this.children.length) return;
          const active = this.getAttribute("active") || "";
          const links = NAV_ITEMS.map(item => {
            const current = item.key === active ? ' aria-current="page"' : "";
            return `<a href="${item.href}"${current}>${item.label}</a>`;
          }).join("\n          ");
          this.innerHTML = `
        <a href="/" class="site-brand-link">
          <h1>PollingData<span>.uk</span></h1>
        </a>
        <p class="subtitle">Next UK General Election Projections (If Held Today) • All 650 Constituencies &amp; 1964–Present Archive</p>
        <nav class="site-nav" aria-label="Primary Navigation">
          ${links}
        </nav>`;
        }
      });
    }

    if (!customElements.get("pd-model-select")) {
      customElements.define("pd-model-select", class extends HTMLElement {
        connectedCallback() {
          if (this.children.length) return;
          const selectId = escHtml(this.getAttribute("select-id") || "modelSelect");
          const label = escHtml(this.getAttribute("label") || "Projection Model");
          this.innerHTML = `<label for="${selectId}">${label}</label><select id="${selectId}">${MODEL_OPTIONS_HTML}</select>`;
        }
      });
    }

    if (!customElements.get("pd-pollster-strip")) {
      customElements.define("pd-pollster-strip", class extends HTMLElement {
        connectedCallback() {
          if (this.children.length) return;
          const logos = POLLSTERS.map(([q, img, title]) =>
            `<a href="/poll-archive?pollster=${encodeURIComponent(q)}" class="pollster-logo-link" title="Filter archive by ${escHtml(title)} polls"><img src="/images/pollsters/${img}" alt="${escHtml(title)} logo" loading="lazy" /></a>`
          ).join("");
          this.innerHTML = `
  <section class="container" aria-label="Tracked British Polling Council Pollsters">
    <div class="pollster-strip">
      <span class="pollster-strip-title">Click Any Tracked British Polling Council (BPC) Member to Filter Their Surveys</span>
      <div class="pollster-logos">${logos}</div>
    </div>
  </section>`;
        }
      });
    }

    if (!customElements.get("pd-footer")) {
      customElements.define("pd-footer", class extends HTMLElement {
        connectedCallback() {
          if (this.children.length) return;
          this.innerHTML = `
  <footer class="site-footer">
    <div class="container">
      <div class="footer-grid">
        <div>
          <strong class="footer-brand">PollingData<span>.uk</span></strong>
          <p class="footer-brand-copy">
            Independent projections for the <strong>next UK General Election (assuming an election were held today)</strong> across all 650 Westminster seats, demographic crosstabs, and General Election results (1964–present).
          </p>
        </div>
        <div>
          <strong class="footer-heading">Explore</strong>
          <ul class="footer-links">
            <li><a href="/">National Overview &amp; 650 Seats</a></li>
            <li><a href="/simulator">Seat Simulator</a></li>
            <li><a href="/maps">Interactive Maps</a></li>
            <li><a href="/voter-breakdown">Voter Breakdown (Gender, Age &amp; Past Vote)</a></li>
            <li><a href="/poll-archive">Full BPC Poll Archive &amp; Weights</a></li>
          </ul>
        </div>
        <div>
          <strong class="footer-heading">Open License &amp; Attribution (CC BY 4.0)</strong>
          <p class="footer-license-copy">
            Original projections, seat models, and commentary by <strong>PollingData.uk</strong> are licensed under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">Creative Commons Attribution 4.0 (CC BY 4.0)</a> — free to share and adapt with attribution to <em>PollingData.uk</em>. Underlying poll figures remain the property of their respective BPC polling organisations; historical election results derive from UK Parliament records (Open Parliament Licence).
          </p>
        </div>
      </div>
    </div>
  </footer>`;
        }
      });
    }
  }

  // ---- Outbound UTM Tagging -------------------------------------------------
  window.withUtm = function (rawUrl, campaignOverride) {
    if (!rawUrl || typeof rawUrl !== "string") return rawUrl;
    if (!/^https?:\/\//i.test(rawUrl) || rawUrl.includes("pollingdata.uk")) return rawUrl;
    try {
      const u = new URL(rawUrl);
      const pageType = detectPageType();
      const pageCamp = campaignOverride || (pageType === "other" ? "site" : pageType);
      u.searchParams.set("utm_source", "pollingdatauk");
      u.searchParams.set("utm_medium", "link");
      u.searchParams.set("utm_campaign", pageCamp);
      return u.toString();
    } catch (_) {
      return rawUrl;
    }
  };

  // ---- GTM / Analytics Event Layer ------------------------------------------
  window.dataLayer = window.dataLayer || [];
  window.pdTrack = function (eventName, params) {
    window.dataLayer.push(Object.assign({ event: eventName }, params || {}));
  };

  document.addEventListener("DOMContentLoaded", function () {
    // 1. Outbound UTM observer
    const applyUtmToDom = function () {
      document.querySelectorAll('a[href^="http"]').forEach(function (a) {
        if (!a.href.includes("pollingdata.uk") && !a.href.includes("utm_source=pollingdatauk")) {
          a.href = window.withUtm(a.href);
        }
      });
    };
    applyUtmToDom();
    if (document.body) {
      new MutationObserver(applyUtmToDom).observe(document.body, { childList: true, subtree: true });
    }

    // 2. Page & interaction telemetry
    const path = window.location.pathname;
    const pageType = detectPageType(path);

    window.pdTrack("page_context", {
      page_type: pageType,
      constituency_slug: path.startsWith("/constituency/") ? decodeURIComponent(path.replace("/constituency/", "")) : ""
    });

    ["modelSelect", "mapModelSelect", "pageModelSelect"].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener("change", function () {
          window.pdTrack("model_change", { model_selected: el.value, page_type: pageType });
        });
      }
    });

    document.querySelectorAll(".chart-mode-btn[data-chart-view]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        window.pdTrack("hero_chart_view", {
          chart_view: btn.dataset.chartView,
          poll_window: document.getElementById("pollWindowSelect")?.value || "30"
        });
      });
    });
    const pollWin = document.getElementById("pollWindowSelect");
    if (pollWin) {
      pollWin.addEventListener("change", function () {
        window.pdTrack("hero_chart_view", { chart_view: "POLLS", poll_window: pollWin.value });
      });
    }

    document.querySelectorAll("[data-map-type]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        window.pdTrack("map_interaction", { map_action: "switch_map_type", map_type: btn.dataset.mapType });
      });
    });
    const layerSel = document.getElementById("layerSelect");
    if (layerSel) {
      layerSel.addEventListener("change", function () {
        window.pdTrack("map_interaction", { map_action: "change_layer", map_layer: layerSel.value });
      });
    }
    ["regionFilter", "brexitFilter", "incumbentFilter", "demoFilter", "statusFilter"].forEach(function (fid) {
      const fEl = document.getElementById(fid);
      if (fEl) {
        fEl.addEventListener("change", function () {
          window.pdTrack("map_interaction", {
            map_action: "filter_change",
            filter_name: fid,
            filter_value: fEl.value,
            filter_region: document.getElementById("regionFilter")?.value || "ALL",
            filter_brexit: document.getElementById("brexitFilter")?.value || "ALL"
          });
        });
      }
    });
    const resetMapBtn = document.getElementById("resetFiltersBtn");
    if (resetMapBtn) {
      resetMapBtn.addEventListener("click", function () {
        window.pdTrack("map_interaction", { map_action: "reset_filters" });
      });
    }

    document.querySelectorAll("[data-scope]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        window.pdTrack("simulator_interaction", { sim_action: "change_scope", sim_scope: btn.dataset.scope });
      });
    });
    document.querySelectorAll("[data-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        window.pdTrack("simulator_interaction", { sim_action: "apply_preset", sim_preset: btn.dataset.preset });
      });
    });
    const dlSvgBtn = document.getElementById("downloadSvgBtn");
    if (dlSvgBtn) {
      dlSvgBtn.addEventListener("click", function () {
        window.pdTrack("simulator_interaction", {
          sim_action: "download_svg",
          sim_scope: document.querySelector("[data-scope].active")?.dataset.scope || "NATIONAL"
        });
      });
    }
    [
      ["shareNativeBtn", "native"],
      ["copyLinkBtn", "copy_link"],
      ["shareXBtn", "x"],
      ["shareBlueskyBtn", "bluesky"],
      ["shareWhatsAppBtn", "whatsapp"]
    ].forEach(function (pair) {
      const el = document.getElementById(pair[0]);
      if (el) {
        el.addEventListener("click", function () {
          window.pdTrack("simulator_interaction", {
            sim_action: "share_click",
            share_channel: pair[1],
            sim_scope: document.querySelector("[data-scope].active")?.dataset.scope || "NATIONAL"
          });
        });
      }
    });

    document.addEventListener("click", function (e) {
      const predItem = e.target.closest(".predictive-item");
      if (predItem) {
        window.pdTrack("constituency_search_select", {
          constituency_name: predItem.textContent.trim().slice(0, 80),
          search_context: pageType
        });
      }
      const hexCell = e.target.closest(".hex-cell");
      if (hexCell) {
        window.pdTrack("map_interaction", {
          map_action: "select_constituency",
          map_type: "HEX",
          constituency_slug: hexCell.dataset.id || ""
        });
      }
      const coalBtn = e.target.closest("[data-coal-party]");
      if (coalBtn) {
        window.pdTrack("simulator_interaction", {
          sim_action: "toggle_coalition",
          sim_preset: coalBtn.dataset.coalParty
        });
      }
      const extLink = e.target.closest('a[href^="http"]');
      if (extLink && !extLink.href.includes("pollingdata.uk")) {
        try {
          const u = new URL(extLink.href);
          window.pdTrack("outbound_methodology_click", {
            link_domain: u.hostname,
            link_text: extLink.textContent.trim().slice(0, 60),
            page_type: pageType
          });
        } catch (_) {}
      }
    });
  });

  window.PD = {
    PARTIES,
    PARTY_META,
    PARTY_NAMES,
    PARTY_SHORT_NAMES,
    PARTY_COLORS,
    NAT_2024,
    MODEL_OPTIONS_HTML,
    badge,
    escHtml,
    escXml,
    foldAscii,
    normName,
    seatMatchesRegion,
    simulateSeatShares
  };
})();
