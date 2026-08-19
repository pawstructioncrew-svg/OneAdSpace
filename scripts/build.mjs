import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDirectory = path.join(rootDirectory, 'public');
const outputDirectory = path.join(rootDirectory, 'dist');
const staticAssets = ['index.html', 'styles.css', 'favicon.svg', 'robots.txt'];

/** @param {string} name */
function readPublicEnvironment(name) {
  const value = process.env[name] ?? '';
  if (value.includes('\n') || value.includes('\r')) {
    throw new Error(`${name} must not contain line breaks.`);
  }
  return value;
}

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });
await Promise.all(
  staticAssets.map((asset) => cp(path.join(sourceDirectory, asset), path.join(outputDirectory, asset))),
);

await build({
  entryPoints: [path.join(sourceDirectory, 'app.js')],
  outfile: path.join(outputDirectory, 'app.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  minify: process.env.NODE_ENV === 'production',
  sourcemap: process.env.NODE_ENV !== 'production',
  legalComments: 'none',
});

const supabaseUrl = readPublicEnvironment('VITE_SUPABASE_URL');
const supabasePublishableKey = readPublicEnvironment('VITE_SUPABASE_PUBLISHABLE_KEY');
if (process.env.VERCEL_ENV && (!supabaseUrl || !supabasePublishableKey)) {
  throw new Error(
    'VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are required for a Vercel build.',
  );
}

const runtimeConfig = {
  supabaseUrl,
  supabasePublishableKey,
  paymentsMode: readPublicEnvironment('VITE_PAYMENTS_MODE') || 'disabled',
  deployment: process.env.VERCEL_ENV ?? 'local',
};
await writeFile(
  path.join(outputDirectory, 'runtime-config.js'),
  `window.__ONE_AD_CONFIG__ = Object.freeze(${JSON.stringify(runtimeConfig)});\n`,
  'utf8',
);

console.info(`Built OneAdSpace browser assets in ${outputDirectory}.`);
