# Postwala

Post one video to Instagram Reels and YouTube Shorts, now or at a set time. You run it yourself, on free plans.

![Postwala on a phone. Every video is a stamp, with a postmark for the time it goes out](docs/screens.png)

Scheduling apps count your posts and charge when you go over. Instagram and YouTube let you post straight to your own accounts for free. Postwala is the screen and the clock for that.

- One video goes to both networks, with a cover picture, caption, title and tags.
- Post now, at 8 PM with one tap, or at any time you pick.
- Drafts, and a change of mind before a post starts going out. Close a new post half way and it waits as a draft.
- Add it to your phone's home screen and it opens like an app.
- Views, likes and comments in one list.
- A failed post tries again by itself, then tells you why it stopped.
- Your videos and logins stay in your own database.

**New project.** The tests use stand-ins for Instagram and YouTube. Try one unimportant post on each network before you rely on it.

## Try it first

No accounts or keys needed:

```bash
git clone https://github.com/yashwanth-1729/postwala.git
cd postwala
npm install
npm run dev
```

Open [localhost:3000/demo](http://localhost:3000/demo). It is the real screen with pretend accounts.

## Set it up

You need a free [Supabase](https://supabase.com) project and somewhere to run a Next.js app, such as [Vercel](https://vercel.com). Your Instagram account has to be a professional one (Business or Creator).

1. **Database.** In Supabase, open the SQL Editor, paste all of [`supabase/schema.sql`](supabase/schema.sql) and press Run.
2. **App.** Fork this repository and import it in Vercel. Add these environment variables:

   | Name | What it is |
   |---|---|
   | `SUPABASE_URL` | Supabase, Project Settings, API |
   | `SUPABASE_SERVICE_ROLE_KEY` | The same page. It opens the whole database, so it belongs only here |
   | `APP_SECRET` | 64 hex characters, from `openssl rand -hex 32` |
   | `OWNER_PASSWORD` | What you log in with, 12 characters or more |

   Deploy, then open the site. If something is missing, it tells you what.
3. **Instagram.** Follow [docs/instagram.md](docs/instagram.md) and add its three keys.
4. **YouTube.** Follow [docs/youtube.md](docs/youtube.md) and add its two keys.
5. Deploy again, log in, and press **Connect** on each network. Check that the names shown are yours.

You can use one network and skip the other. All settings are listed in [`.env.example`](.env.example).

Scheduled posts need the site to be on the internet, because the database calls it. On your own computer you can use everything except the clock and connecting accounts.

## How it works

```mermaid
flowchart LR
  you[You] -->|video| store[(Private store)]
  you -->|caption, time| db[(Database)]
  db -->|every minute, if something is due| app[Your site]
  store --> app
  app --> ig[Instagram]
  app --> yt[YouTube]
```

The clock is inside the database (`pg_cron`), so a free Vercel plan is enough. It calls the site only when a post is due, with a password that is made in the database's vault and never shown. Instagram gets the video ten minutes early, because it needs time to process, and publishes on time.

### A post should never go out twice

When the connection drops half way, nobody knows whether the post went out. Trying again blindly makes a second one. So Postwala saves the network's own handle for the post before anything is published, and asks about that handle before every new try. The logic is in [`src/lib/social/run.ts`](src/lib/social/run.ts). Its test runs 3,000 broken posts, with lost answers, crashes and slow replies, and fails if any of them goes out twice.

A post that is more than three hours late is held back for you to decide.

## Limits

| | |
|---|---|
| Video | MP4 or MOV, 3 seconds to 3 minutes, up to 50 MB (Supabase's free limit for one file) |
| Instagram | 50 or 100 posts a day. [Meta's own pages](https://developers.facebook.com/docs/instagram-platform/content-publishing/) say both |
| YouTube | [100 uploads a day](https://developers.google.com/youtube/v3/determine_quota_cost) |
| People | One owner, one account on each network |

YouTube picks its own cover for Shorts. Videos are deleted from the store a week after they went out.

## Put it inside your own app

The tool is three folders: `src/lib/social`, `src/components/social` and `src/app/api/social`. Everything about the app around them is in the two `host.ts` files, and its colours stay inside `postwala.css`. It uses Tailwind, with the colour names from `src/app/globals.css`. Copy the folders, rewrite those two files for your own login, and run `supabase/schema.sql`.

## Help out

Bug reports and pull requests are welcome. Run `npm run check` first. More in [CONTRIBUTING.md](CONTRIBUTING.md).

Not made by, or connected with, Instagram, Meta, YouTube or Google. [MIT licence](LICENSE).
