import fs from "node:fs";
import path from "node:path";

function findExistingLogo(subdir: "parties" | "pollsters", slug: string | null | undefined): string | null {
  if (!slug) return null;
  const roots = [
    path.resolve(process.cwd(), "public/images", subdir),
    path.resolve(process.cwd(), "apps/uk/public/images", subdir),
  ];
  for (const dir of roots) {
    for (const ext of ["svg", "png", "webp"]) {
      const file = path.join(dir, `${slug}.${ext}`);
      if (fs.existsSync(file) && fs.statSync(file).size > 50) {
        return `/images/${subdir}/${slug}.${ext}`;
      }
    }
  }
  return null;
}

export function getPartyLogoUrl(slug: string | null | undefined): string | null {
  return findExistingLogo("parties", slug);
}

export function getPollsterLogoUrl(slug: string | null | undefined): string | null {
  return findExistingLogo("pollsters", slug);
}
