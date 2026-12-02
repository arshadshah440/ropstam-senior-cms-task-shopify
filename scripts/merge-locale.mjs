#!/usr/bin/env node
/**
 * Merge the bundle builder translations into a theme's locale file without
 * overwriting the theme's own keys.
 *
 * Usage:
 *   node scripts/merge-locale.mjs <theme>/locales/en.default.json [locales-merge/en.default.json]
 *
 * Shopify locale files may contain comments (JSONC), so they are stripped with
 * a small string-aware scanner before parsing. A leading header comment block
 * is preserved; inline comments cannot survive a JSON round trip and are
 * dropped (the file stays valid for Shopify).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const [target, source = join(dirname(fileURLToPath(import.meta.url)), '..', 'locales-merge', 'en.default.json')] =
  process.argv.slice(2);

if (!target) {
  console.error('Usage: node scripts/merge-locale.mjs <theme>/locales/en.default.json [fragment.json]');
  process.exit(1);
}

/** Remove // and /* *\/ comments outside of string literals. */
function stripJsonComments(text) {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (ch === '\\') {
        out += next;
        i++;
      } else if (ch === '"') {
        inString = false;
      }
    } else if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
    } else {
      out += ch;
    }
  }
  return out;
}

const merge = (base, add) => {
  for (const key of Object.keys(add)) {
    base[key] =
      add[key] && typeof add[key] === 'object' && base[key] && typeof base[key] === 'object'
        ? merge(base[key], add[key])
        : add[key];
  }
  return base;
};

const raw = readFileSync(target, 'utf8');
const header = (raw.match(/^\s*\/\*[\s\S]*?\*\/\s*/) || [''])[0];
const base = JSON.parse(stripJsonComments(raw.slice(header.length)));
const add = JSON.parse(readFileSync(source, 'utf8'));

writeFileSync(target, header + JSON.stringify(merge(base, add), null, 2) + '\n');
console.log(`Merged ${source} into ${target}`);
