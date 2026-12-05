import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT_DIR } from '@mintora/config';

/**
 * Release notes for the #changelog channel.
 *
 * CHANGELOG.md (English) is the source; CHANGELOG.<locale>.md (for example
 * CHANGELOG.tr.md) holds translations. Each release is a `## <version>` (or
 * `## [<version>] - <date>`) section. When package.json's version changes the
 * worker posts that section automatically, so a release is:
 * bump the version + add a section → deploy.
 */

const HEADING = /^##\s+\[?v?([0-9][^\]\s]*)\]?(?:\s*[-–—]\s*(.+))?\s*$/;

function readFile(locale) {
  const names = locale && locale !== 'en' ? [`CHANGELOG.${locale}.md`, 'CHANGELOG.md'] : ['CHANGELOG.md'];
  for (const name of names) {
    const file = join(ROOT_DIR, name);
    if (existsSync(file)) return readFileSync(file, 'utf8');
  }
  return null;
}

/** Parses a changelog into releases: `{ version, date, body }`, newest first. */
export function parseChangelog(text) {
  const releases = [];
  let current = null;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const match = line.match(HEADING);
    if (match) {
      current = { version: match[1], date: match[2]?.trim() ?? null, lines: [] };
      releases.push(current);
    } else if (current) current.lines.push(line);
  }
  return releases.map(({ lines, ...release }) => ({ ...release, body: lines.join('\n').trim() }));
}

/** Notes of one release in a language (falls back to English), or null. */
export function releaseNotes(version, locale = 'en') {
  const find = (text) => parseChangelog(text).find((release) => release.version === version) ?? null;
  return find(readFile(locale)) ?? (locale === 'en' ? null : find(readFile('en')));
}
