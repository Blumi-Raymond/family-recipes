# Family Recipes

A family recipe app: scan cookbook pages with AI, review, save, find.
Next.js (TypeScript) + Supabase + Vercel.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
```

Settings go in `.env.local` (copy `.env.example`).

## Checks (before every push)

```bash
npx tsc --noEmit && npm run lint && npm test && npm run build
```

## Docs

- `docs/direct-scan-setup.md` — turning on automatic scanning (API key), step by step (Hebrew)
- `docs/design.md` — the design rules for every screen
- `supabase/migrations/` — the database (each file is run once in Supabase → SQL Editor)
- `npm run scan:test -- page.jpg` — try the automatic scan on a photo (needs the key)
