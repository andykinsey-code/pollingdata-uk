# Security Policy

## Supported Versions

Security updates are actively applied to the current production deployment (`main` branch / `v2.0.x`) hosted at [https://pollingdata.uk](https://pollingdata.uk).

| Version | Supported |
| ------- | --------- |
| 2.0.x (`main`) | Yes |
| 1.0.x | No |
| < 1.0.0 | No |

## Reporting a Vulnerability

If you discover a security vulnerability in **PollingData.uk**—including cross-site scripting (XSS), edge worker injection, content security policy bypasses, or pipeline supply-chain issues—please report it responsibly by emailing:

* **Email:** [andy@pollingdata.uk](mailto:andy@pollingdata.uk)

Please **do not** open a public GitHub issue for undisclosed security vulnerabilities.

### What to Include
* The affected URL, endpoint, or file path
* A clear description of the vulnerability and potential impact
* Step-by-step instructions or a proof-of-concept to reproduce the issue

### Response Timeline
* **Initial Acknowledgement:** Within 72 hours of receipt
* **Status Update & Triage:** Within 7 days
* **Coordinated Disclosure:** Please allow 14 to 30 days for a fix to be deployed before publishing details

## Scope

### In Scope
* `https://pollingdata.uk` and its Cloudflare Worker edge routes (`/`, `/simulator`, `/maps`, `/voter-breakdown`, `/poll-archive`, `/constituency/*`, `/og/*`)
* Client-side JavaScript, HTML, and SVG rendering logic in this repository
* Automated data-aggregation scripts under `scripts/`

### Out of Scope
* Third-party services and upstream providers (Cloudflare, GitHub, OpenFreeMap, UK Parliament Members API, Google Tag Manager / Google Analytics)
* Volumetric denial-of-service (DoS/DDoS) or automated high-rate scraping tests
* Reports of missing best-practice headers or DNS records without a demonstrable exploit path

## Safe Harbor

We welcome good-faith security research. We will not initiate legal action against researchers who follow this policy, avoid accessing or modifying data that does not belong to them, and avoid service disruption.
