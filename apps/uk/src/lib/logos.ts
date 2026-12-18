import fs from "node:fs";
import path from "node:path";

const PARTIES_DIR = path.resolve(process.cwd(), "public/images/parties");
const POLLSTERS_DIR = path.resolve(process.cwd(), "public/images/pollsters");

export function getPartyLogoUrl(slug: string | null | undefined): string | null {
  if (!slug) return null;
  for (const ext of ["svg", "png", "webp"]) {
    const file = path.join(PARTIES_DIR, `${slug}.${ext}`);
    if (fs.existsSync(file) && fs.statSync(file).size > 200) {
      return `/images/parties/${slug}.${ext}`;
    }
  }
  return null;
}

export function getPollsterLogoUrl(slug: string | null | undefined): string | null {
  if (!slug) return null;
  for (const ext of ["svg", "png", "webp"]) {
    const file = path.join(POLLSTERS_DIR, `${slug}.${ext}`);
    if (fs.existsSync(file) && fs.statSync(file).size > 200) {
      return `/images/pollsters/${slug}.${ext}`;
    }
  }
  return null;
}
