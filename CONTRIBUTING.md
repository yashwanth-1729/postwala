# Contributing

```bash
npm install
npm run dev     # then open localhost:3000/demo
npm run check   # types, lint and tests
```

- A change to `src/lib/social/run.ts` needs a test that fails without it. The rule that a post never goes out twice comes before everything else.
- Database changes go into `supabase/schema.sql`, with a test in `supabase/schema.test.ts`. The tests run on a real Postgres, so nothing has to be installed.
- Keep words on the screen short and plain. Many people who use this do not read English as their first language.
- For something big, such as another network, open an issue first.
