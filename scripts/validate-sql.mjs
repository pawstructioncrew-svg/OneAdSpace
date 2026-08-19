import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, parsePlPgSQL } from '@libpg-query/parser';

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationDirectory = path.join(rootDirectory, 'supabase', 'migrations');
const migrationFiles = (await readdir(migrationDirectory))
  .filter((fileName) => fileName.endsWith('.sql'))
  .sort();

if (migrationFiles.length === 0) throw new Error('No Supabase migrations were found.');

for (const fileName of migrationFiles) {
  const filePath = path.join(migrationDirectory, fileName);
  const sql = await readFile(filePath, 'utf8');
  await parse(sql);

  const functions = sql.match(/create or replace function[\s\S]*?\$\$;/gi) ?? [];
  for (const functionDeclaration of functions) await parsePlPgSQL(functionDeclaration);
  console.info(`Validated ${fileName}: SQL + ${functions.length} PL/pgSQL functions.`);
}
