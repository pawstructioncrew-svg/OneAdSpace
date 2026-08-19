# Vercel API functions

These functions are the production HTTP boundary. They require Supabase server credentials from the Vercel environment and never fall back to the local JSON store. Shared implementation lives under `server/` so it remains testable outside Vercel.
