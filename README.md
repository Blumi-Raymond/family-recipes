# Family Recipes

**Photograph a cookbook page — get a clean, searchable recipe.**
A bilingual (Hebrew / English) recipe app for families: scan printed or
handwritten pages, review what was read, and keep every recipe in one shared,
searchable place — instead of a shelf of cookbooks and loose notes.

**Live:** [family-recipes-sata.vercel.app](https://family-recipes-sata.vercel.app)

<p align="center">
  <img src="docs/screenshots/recipes.webp" alt="Recipe list with search and filters" width="49%">
  <img src="docs/screenshots/recipe.webp" alt="A recipe page" width="49%">
  <img src="docs/screenshots/scan-review.webp" alt="Reviewing a scanned cookbook page next to the form" width="49%">
  <img src="docs/screenshots/recipe-he.webp" alt="The same app in Hebrew, right to left" width="49%">
</p>
<p align="center"><sub>Demo data · dish pictures are illustrations</sub></p>

## What it does

- **Scan → review → save.** Upload 1–4 photos of a page. A vision model reads
  the recipe into structured data (ingredients with amounts, steps, servings,
  times, meat / dairy / pareve). The result opens in the normal recipe form,
  next to the page photo, with "worth checking" marks on anything uncertain —
  nothing is saved until a person approves it.
  - Two ways to run it: **automatic** (server calls the Anthropic API, with a
    daily quota per user and cost logging), or a **free path** (copy a prompt,
    paste the model's answer from any chat — parsed and validated the same way).
- **Family kitchens.** Everyone has a private kitchen and can create or join
  family kitchens through one-time invite links. Roles (manager / member) and
  every permission are enforced in the database. Recipes can be moved or
  copied between kitchens, and whole cookbooks moved — photos included.
- **Two languages, one site.** Full Hebrew (RTL) and English UI. Recipes are
  shown in the reader's language — translated once and stored, with a link to
  the original.
- **Favorites.** A heart on any recipe from any of your kitchens — a personal
  list, no copies.
- **Made for the kitchen.** Cooking mode (tick off ingredients and steps, kept
  on the device), search and filters in the URL, cookbooks with covers, a
  30-day recycle bin, and an admin page for quotas, usage and costs.

## Tech

| | |
|---|---|
| App | Next.js 16 (App Router, Server Components, Server Actions, `cacheComponents`), React 19, TypeScript |
| Data | Supabase — Postgres, Row Level Security, Auth (Google + email), Storage |
| AI | Anthropic API over plain HTTP (no SDK): JSON-schema output, retries, model fallback |
| UI | Tailwind CSS 4, self-hosted fonts, RTL-first |
| Validation | zod — the same rules in the browser and on the server |
| Hosting | Vercel (functions in Frankfurt, next to the database) |

## Engineering highlights

- **Security lives in the database.** Every table has RLS; sensitive operations
  are `SECURITY DEFINER` functions that check membership and role themselves.
  The app holds no service-role key. Invite links store only a hash for lookup,
  are single-use and expire after 7 days.
- **Multi-step operations that can't half-fail.** Moving a recipe between
  kitchens copies the image files first, then one SQL transaction verifies the
  copies exist and moves every row; any failure rolls the files back
  (`lib/family/move.ts`).
- **Schema as code.** 11 hand-written migrations, each a single transaction
  that refuses to run twice. Permission tests run against a real Postgres with
  real RLS, playing several users (`supabase/tests/`).
- **Forgiving input, strict output.** Pasted model answers are repaired (code
  fences, Hebrew quote marks inside JSON) and then validated against the same
  schema the API is given (`lib/scan/`).
- **Tested where it's easy to get wrong:** amounts and ranges, form ↔ database
  mapping, scan answers, every error path of the automatic scan (mocked API and
  database) — 90+ tests with `node:test`.
- **No layout shift.** Measured at 0 on every page; skeletons appear only if a
  page takes longer than 700 ms.

## Project structure

```
app/[lang]/        pages (he / en), grouped by (app) and (auth)
components/        shared UI (ui.tsx, dialog, menu, gallery, cooking mode...)
lib/actions/       Server Actions — every change goes through here (zod-checked)
lib/data/          server-side reads
lib/scan/          prompt, answer schema, parsing, the API call
lib/family/        kitchens, permissions, moving files between kitchens
lib/i18n/          dictionaries (he is the source, en must match — TypeScript checks)
supabase/          migrations and database tests
tests/             unit tests
docs/              design rules, setup guides
```

## Run locally

```bash
npm install
cp .env.example .env.local   # Supabase URL + publishable key (+ ANTHROPIC_API_KEY, optional)
npm run dev                  # http://localhost:3000
```

Database: run the files in `supabase/migrations/` in order (Supabase → SQL Editor).

## Checks (before every push)

```bash
npx tsc --noEmit && npm run lint && npm test && npm run build
```

## Docs

- [`docs/direct-scan-setup.md`](docs/direct-scan-setup.md) — turning on automatic scanning (API key), step by step (Hebrew)
- [`docs/design.md`](docs/design.md) — the design rules for every screen
- [`supabase/tests/README.md`](supabase/tests/README.md) — running the database tests
- `npm run scan:test -- page.jpg` — try the automatic scan on a photo (needs the key)
