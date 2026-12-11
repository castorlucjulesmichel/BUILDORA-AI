import { mkdir, copyFile } from 'node:fs/promises';

const files = [
  'index.html',
  'account.html',
  'i18n.js',
  'supabase-config.js',
  'manifest.webmanifest',
  'sw.js',
  'icon.svg'
];
await mkdir('www', { recursive: true });
for (const file of files) await copyFile(file, 'www/' + file);
console.log('Copied BUILDORA web application assets to www/.');
