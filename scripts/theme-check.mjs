#!/usr/bin/env node
/**
 * Run Shopify Theme Check on a theme directory and fail only on offenses in
 * the bundle builder's own files (the host theme's findings are not ours).
 *
 * Usage: node scripts/theme-check.mjs <theme-dir>
 * Requires: npm install @shopify/theme-check-node
 */
import { check } from '@shopify/theme-check-node';

const SEVERITY = ['ERROR', 'WARNING', 'INFO'];
const themeDir = process.argv[2];
if (!themeDir) {
  console.error('Usage: node scripts/theme-check.mjs <theme-dir>');
  process.exit(1);
}

const offenses = (await check(themeDir)).filter((o) => /bundle-builder/.test(o.uri));
for (const o of offenses) {
  const file = o.uri.split('/').slice(-2).join('/');
  console.log(`${SEVERITY[o.severity] || o.severity} ${file}:${o.start.line + 1} ${o.check}: ${o.message}`);
}

const errors = offenses.filter((o) => o.severity === 0).length;
console.log(`Bundle builder files: ${errors} error(s), ${offenses.length - errors} warning(s)/info.`);
process.exit(errors ? 1 : 0);
