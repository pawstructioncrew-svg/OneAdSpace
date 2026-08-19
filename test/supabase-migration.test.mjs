import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationUrl = new URL('../supabase/migrations/202608190001_one_ad_space.sql', import.meta.url);

test('Supabase migration contains the privacy, atomicity, and realtime invariants', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  const privateTables = [
    'oas_settings',
    'oas_auctions',
    'oas_bids',
    'oas_ads',
    'oas_payments',
    'oas_pulse_votes',
    'oas_rate_limits',
  ];

  for (const table of privateTables) {
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
    assert.match(sql, new RegExp(`revoke all on table public\\.${table} from anon, authenticated`, 'i'));
  }
  assert.match(sql, /transaction_hash text not null unique/i);
  assert.match(sql, /for update;/i);
  assert.match(sql, /security definer[\s\S]*set search_path = ''/i);
  assert.match(sql, /alter publication supabase_realtime add table public\.oas_public_events/i);
  assert.match(sql, /cron\.schedule\([\s\S]*one-ad-space-advance[\s\S]*\* \* \* \* \*/i);
  assert.match(sql, /grant select on table public\.oas_public_events to anon, authenticated/i);
  assert.doesNotMatch(sql, /grant select on table public\.oas_(bids|payments) to anon/i);
});
