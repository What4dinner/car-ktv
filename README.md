# Car KTV · 车载 KTV 歌词

在车里放 Spotify，屏幕上逐字显示歌词，全车人一起唱。车机浏览器打开网页，手机扫码连上 Spotify，不用在车上打字。

*KTV-style, word-by-word lyrics for the car browser, synced to what is playing on Spotify. English below.*

![正在唱的歌词](docs/images/player.png)

## 怎么用

1. 车停好后，用车机浏览器打开网页。
2. 选一种方式连接 Spotify，只需要做一次：
   - **用手机扫码**：在手机上按提示建一个免费的 Spotify 应用，粘贴 Client ID，登录并同意。车机会自动进入歌词页，车上不用打字。
   - **在这块屏幕上登录**：直接在车机浏览器里完成同样的步骤。
3. 在 Spotify 放歌就行。

界面有中文和英文，默认跟随浏览器语言，右上角可以切换。

点一下屏幕会出现控制条：切换主题（封面流光、毛玻璃、KTV 描边、白天、纯黑夜间）、调字号、调快慢、换一版歌词、退出。

**为什么每个人都要建自己的 Spotify 应用？** Spotify 规定，个人开发者的应用只能给拥有者和最多 5 个手动添加的人使用，而且拥有者要有 Premium。只有通过审核的企业才能开放给所有人，所以没法共用一个应用。

| 车机首页 | 手机上的步骤 |
|---|---|
| ![车机首页](docs/images/home.png) | ![手机教程](docs/images/phone.png) |

![五个主题](docs/images/themes.png)

## 歌词从哪来

- [LyricsPlus](https://lyricsplus.binimum.org)：有逐字时间，非官方的公开服务，可能随时失效。
- [LRCLIB](https://lrclib.net)：开放的歌词库，大多只有逐行时间。没有逐字时间时，每个字的快慢是估算的。

两边会互相核对，防止显示错歌。歌词不对时，可以点“换一版歌词”。

## 隐私

- Spotify 的登录凭证只存在车机浏览器里，不会经过或存在服务器上。
- 扫码时，手机会把一次性登录码经服务器转给车机。没有车机里的 PKCE 密钥，这个登录码换不到凭证；它被读取一次后立即删除，最长保留 10 分钟。
- 查歌词时，歌名、歌手、专辑和时长会发给上面两个歌词服务。
- 没有统计、没有广告、没有账号系统。

## 自己部署（免费）

需要 Node.js 20 以上和一个 Cloudflare 账号（免费版即可，不用绑卡）。

```bash
npm install
npx wrangler login
npm run deploy
```

官方实例在 **https://ktv.zhumian.ca/**，直接用就行，不需要自己部署。

想部署自己的一份：先修改 `wrangler.jsonc` 里的 `routes`，换成你在 Cloudflare 上的域名，例如 `ktv.example.com`，部署时会自动建好 DNS 记录。没有域名的话，删掉 `routes`，并把 `workers_dev` 改成 `true`，网址就是 `https://ktv.<你的账户子域>.workers.dev`。

**选好网址再分享出去。** 每个用户都会把这个网址填进自己的 Spotify 应用，网址变了，大家都要重新改。

本地开发：运行 `npm run dev`，然后打开 `http://127.0.0.1:8787/`。Spotify 不接受 `localhost` 作为回调地址。运行 `npm test` 跑测试。

## 代码结构

| 文件 | 作用 |
|---|---|
| `public/js/lyrics-sources.js` | 查找、核对、排序歌词 |
| `public/js/lyrics-parse.js` | 解析 LRC / LyricsPlus，去掉片头的制作人名单 |
| `public/js/karaoke.js` | 把一句拆成逐个填色的字，估算没有逐字时间的歌 |
| `public/js/lyric-view.js` | 歌词滚动和填色 |
| `public/js/clock.js` | 根据 Spotify 每 3 秒一次的进度推算当前位置 |
| `public/js/themes.js`, `palette.js` | 封面取色和五个主题，保证文字对比度 |
| `public/js/pairing.js`, `auth.js` | 扫码配对和 Spotify 登录（PKCE） |
| `src/worker.js` | 托管网页，中转一次性登录码 |

没有编译步骤，改完刷新浏览器就能看到。

---

## English

Open the page in your car's browser, connect Spotify, and the lyrics of whatever Spotify is playing fill in word by word, karaoke style.

- **Two ways to connect:** scan the QR code and finish on your phone, or sign in directly on the car screen. The UI is in Chinese and English, follows the browser language, and can be switched in the top-right corner.
- **Setup:** each user creates a free Spotify developer app (Spotify only allows the owner plus 5 added users per personal app, and the owner needs Premium), pastes its Client ID on the phone, and logs in. The phone hands a one-time authorization code to the car through the Worker. The car holds the PKCE verifier, so the code is useless to anyone else.
- **Lyrics:** word-synced from LyricsPlus (unofficial, may disappear), line-synced from LRCLIB as a fallback, with per-word timing estimated when only line timing exists. The title, artist, album and duration are sent to both services.
- **Use it:** https://ktv.zhumian.ca/ — no need to deploy your own.
- **Deploy your own:** `npm install && npx wrangler login && npm run deploy` (Cloudflare free plan). First set `routes` in `wrangler.jsonc` to a domain on your Cloudflare account, or remove `routes` and set `workers_dev` to `true` for a `*.workers.dev` address. Settle the URL before sharing it: every user registers it as their redirect URI.
- **Develop:** `npm run dev`, open `http://127.0.0.1:8787/`; `npm test`.

Not affiliated with Spotify or Tesla. MIT licensed.
