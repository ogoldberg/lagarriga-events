# Agenda La Garriga (agendalagarriga.org)

The Agenda La Garriga site: one page that shows the "La Garriga Events" Google calendar as a clean, filterable list
(English, Catalan, Spanish), with Google's own calendar embedded and subscribe links.

## How it works
- `public/index.html` is the whole page. It calls `/api/events` and sends event suggestions to `/api/submit`.
- `api/events.js` is a Vercel function. It reads the calendar's public iCal feed, expands weekly
  repeats, and returns JSON. Vercel caches it for 15 minutes, so edits in Google Calendar show up
  on the site within about 15 minutes.
- Events longer than a day go in "On now and this season". Repeating events are listed once under
  "Weekly classes" and hidden from the day list unless a visitor ticks "Show weekly classes".
- Events use the trilingual format in `FORMAT.md`: titles "English | Català | Español" and
  descriptions with `[en]`, `[ca]`, `[es]`, `[links]` and `[meta]` blocks. The language toggle
  shows only the matching title and block, plus the links with translated labels; `[meta]` is
  never shown. Older two-part titles ("English | Català") show the Catalan for CA and the English
  for EN and ES, and older descriptions without blocks are shown whole. Search matches all three
  languages.
- The submission form uses Vercel BotID and queues suggestions in private Vercel Blob. The daily
  ingester runs each suggestion through an independent draft and review before it can appear on
  the calendar. It removes processed submissions from the queue.

## Before it can go live
1. In Google Calendar: Settings → La Garriga Events → Access permissions → tick
   "Make available to public" (see all event details). The feed and the embed need this.
2. Push this folder to a GitHub repo and import it in Vercel (framework: Other). The build bundles the BotID browser module with the static page.
3. Add the domain in Vercel → Project → Settings → Domains, and set the DNS records it shows.
4. Create a private Vercel Blob store linked to the project. Set `BLOB_READ_WRITE_TOKEN` and a
   random `SUBMIT_SALT` in Vercel. Add the same Blob token to the daily ingest environment.
   The ingest instructions are in `ingest/RUN.md`.

## Local check
`npm ci`, then `npm run build` and `npx vercel dev` and open http://localhost:3000.
