# La Garriga Events site

A one-page site that shows the "La Garriga Events" Google calendar as a clean, filterable list
(English, Catalan, Spanish), with Google's own calendar embedded and subscribe links.

## How it works
- `public/index.html` is the whole page. It calls `/api/events`.
- `api/events.js` is a Vercel function. It reads the calendar's public iCal feed, expands weekly
  repeats, and returns JSON. Vercel caches it for 15 minutes, so edits in Google Calendar show up
  on the site within about 15 minutes. No API key or database.
- Events longer than a day go in "On now and this season". Repeating events are listed once under
  "Weekly classes" and hidden from the day list unless a visitor ticks "Show weekly classes".
- Titles written as "English | Català" show the English as the title and the Catalan under it.

## Before it can go live
1. In Google Calendar: Settings → La Garriga Events → Access permissions → tick
   "Make available to public" (see all event details). The feed and the embed need this.
2. Push this folder to a GitHub repo and import it in Vercel (framework: Other, no build command).
3. Add the domain in Vercel → Project → Settings → Domains, and set the DNS records it shows.

## Local check
`npm install`, then `npx vercel dev` and open http://localhost:3000.
