# Database tests

Permission tests for the SQL in `supabase/migrations/` (real Postgres, real RLS).
Not run by `npm test` — they need a local Postgres 16.

```bash
# a fresh database with a stand-in for Supabase's auth/storage/cron
createdb t
psql -d t -f supabase/tests/stub.sql
for f in supabase/migrations/*.sql; do psql -d t -v ON_ERROR_STOP=1 -f "$f"; done
psql -d t -v ON_ERROR_STOP=1 -f supabase/tests/family_sharing.test.sql   # ends with "part2 ok"
```

`family_sharing.test.sql` plays four users (manager, member, outsider,
another) and checks every rule of family sharing: who sees what, who may edit,
invites (used / expired / cancelled), last manager, moving recipes and books
between kitchens, files, and what happens when accounts are deleted.

`copy_recipe.test.sql` (on a fresh database, the same way; ends with
"copy ok") checks copying a recipe to another kitchen and invite links that
can be copied again.

`favorites.test.sql` (fresh database, same way; ends with "favorites ok")
checks the hearts: only her own, only recipes she can see, leaving and
rejoining a family, deleting a recipe.
