# Car KTV

**English** | [简体中文](README.zh-CN.md)

Play Spotify in the car and sing along: the lyrics fill in word by word, karaoke style, for everyone in the car to see. Open the page in the car's browser, then connect Spotify by scanning a QR code with your phone or right on the screen.

![Lyrics being sung](docs/images/player.png)

## How to use

> **We recommend deploying your own copy to Cloudflare.** It's free and takes a few minutes; see [Deploy to Cloudflare](#deploy-to-cloudflare-free).
>
> To try it first, use my deployment at [ktv.zhumian.ca](https://ktv.zhumian.ca/). It runs on Cloudflare's free plan, which has a daily request limit, so it may be unavailable for a while when many people use it.

1. Park, then open your deployment's address in the car's browser.
2. Connect Spotify one of two ways. You only do this once:
   - **Scan with your phone:** follow the steps on your phone to create a free Spotify app, paste its Client ID, then sign in and agree. The car switches to the lyrics on its own, so there's no typing in the car.
   - **Sign in on this screen:** do the same steps in the car's browser.
3. Play a song on Spotify.

The page is in English and Chinese. It follows the browser's language, and you can switch in the top-right corner.

Tap the screen to show the controls: themes (Cover glow, Frosted, KTV outline, Daylight, Night black), text size, timing, other lyrics, and quit.

**Why does everyone need their own Spotify app?** Spotify lets a personal developer app be used only by its owner and up to 5 added users, and the owner needs Premium. Opening an app to everyone requires an approved business, so one app can't be shared.

| Car home screen | Steps on the phone |
|---|---|
| ![Car home screen](docs/images/home-en.png) | ![Phone setup](docs/images/phone.png) |

![The five themes](docs/images/themes.png)

## Where the lyrics come from

- [LyricsPlus](https://lyricsplus.binimum.org): word-level timing. It's an unofficial public service and may stop working at any time.
- [NetEase Cloud Music](https://music.163.com): word-level timing for many songs. NetEase doesn't allow web pages to query it directly, so your deployment's server looks it up, checking the title, artist and length to avoid cover versions.
- [LRCLIB](https://lrclib.net): an open lyrics database, mostly with line-level timing.

Word-synced lyrics fill in word by word. Line-synced lyrics light up a whole line at a time.

The sources are checked against each other so a different song's lyrics don't show up. If the lyrics are wrong, tap "Other lyrics".

## Privacy

- Your Spotify sign-in stays in the car's browser. It never passes through or is stored on the server.
- When you scan, the phone passes a one-time authorization code to the car through the server. The code can't be exchanged without the PKCE secret held by the car. It's deleted as soon as it's read, and kept for 10 minutes at most.
- To find lyrics, the song title, artist, album and length are sent to the lyrics services above. NetEase lookups go through your server and use 1 to 2 server requests per new song.
- No analytics, no ads, no accounts.

## Deploy to Cloudflare (free)

You need Node.js 20 or newer and a Cloudflare account. The free plan is enough and needs no card.

```bash
npm install
npx wrangler login
npm run deploy
```

First, change `routes` in `wrangler.jsonc` to a domain on your Cloudflare account, such as `ktv.example.com`. Deploying creates the DNS record for you. If you don't have a domain, remove `routes` and set `workers_dev` to `true`. The address is then `https://ktv.<your-account-subdomain>.workers.dev`.

**Settle the address before you share it.** Every user enters it in their own Spotify app. If it changes, everyone has to update their settings.

Local development: run `npm run dev`, then open `http://127.0.0.1:8787/`. Spotify doesn't accept `localhost` as a redirect address. Run `npm test` for the tests.

## Deploy to your own server

You can also run it on any server with Node.js 20 or newer, such as a VPS or a home NAS. One program serves both the page and the QR pairing relay. Pairing data is kept in memory, so there's no database.

**HTTPS is required.** Spotify only accepts https redirect addresses, and browsers only provide the encryption that sign-in needs over https. So you need a domain and a reverse proxy to handle the certificate.

### Option 1: run it directly

```bash
git clone https://github.com/What4dinner/car-ktv.git
cd car-ktv
npm start            # listens on 127.0.0.1:8787; change with the PORT and HOST environment variables
```

There's no `npm install` step: it has no runtime dependencies. To keep it running, use a process manager such as systemd or pm2.

### Option 2: Docker

```bash
docker build -t car-ktv .
docker run -d --name car-ktv --restart unless-stopped -p 127.0.0.1:8787:8787 car-ktv
```

### Set up HTTPS (Caddy example)

[Caddy](https://caddyserver.com) gets and renews certificates automatically. Point your domain at the server, then put this in your `Caddyfile`:

```
ktv.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

Nginx works too: reverse-proxy `https://ktv.example.com` to `http://127.0.0.1:8787`.

The Redirect URI each user enters in their Spotify app is then `https://ktv.example.com/`, including the final slash. The setup page shows the correct address automatically.

## Code layout

| File | What it does |
|---|---|
| `public/js/lyrics-sources.js` | Finds, checks and ranks lyrics |
| `public/js/lyrics-parse.js` | Parses LRC and LyricsPlus, removes credits at the start |
| `public/js/karaoke.js` | Splits a line into words to fill, estimates timing when there's no word timing |
| `public/js/lyric-view.js` | Lyric scrolling and filling |
| `public/js/clock.js` | Works out the current position from Spotify's progress, which arrives every 3 seconds |
| `public/js/themes.js`, `palette.js` | Cover colors and the five themes, keeping text readable |
| `public/js/i18n.js` | English and Chinese text |
| `public/js/pairing.js`, `auth.js` | QR pairing and Spotify sign-in (PKCE) |
| `src/worker.js` | Cloudflare version: serves the page, relays the one-time code, looks up NetEase lyrics |
| `server/node-server.js` | Self-hosted version: the same API, with data in memory |

There's no build step. Edit a file and reload the browser.

Not affiliated with Spotify or Tesla. MIT licensed.
