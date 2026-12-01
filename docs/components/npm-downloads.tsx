import { site } from '@/lib/site';

// The day the package was first published on npm, where the total starts.
const FIRST_PUBLISHED = '2026-05-08';
const DAY = 86_400_000;

const isoDate = (time: number) => new Date(time).toISOString().slice(0, 10);

async function downloadsBetween(start: number, end: number) {
  const response = await fetch(
    `https://api.npmjs.org/downloads/point/${isoDate(start)}:${isoDate(end)}/${site.packageName}`,
    { next: { revalidate: 86400 }, signal: AbortSignal.timeout(4000) },
  );
  if (!response.ok) return null;
  const data = await response.json();
  return Number.isSafeInteger(data.downloads) && data.downloads >= 0 ? (data.downloads as number) : null;
}

// npm answers at most 18 months per request, so the total since the first
// publish is added up a year at a time.
async function totalDownloads() {
  const start = Date.parse(FIRST_PUBLISHED);
  const end = Date.now();
  let downloads = 0;
  for (let from = start; from <= end; from += 365 * DAY) {
    const count = await downloadsBetween(from, Math.min(from + 364 * DAY, end));
    if (count === null) return null;
    downloads += count;
  }
  return { downloads, end: isoDate(end) };
}

export async function NpmDownloads() {
  let stats: { downloads: number; end: string } | null;
  try {
    stats = await totalDownloads();
  } catch {
    return null;
  }
  if (!stats) return null;
  return (
    <a className="npm-downloads" href={site.npm} title={`npm downloads · ${FIRST_PUBLISHED} to ${stats.end}`}>
      <span>{new Intl.NumberFormat('en').format(stats.downloads)}</span> downloads{' '}
      <span className="npm-downloads-source">on npm</span>
    </a>
  );
}
