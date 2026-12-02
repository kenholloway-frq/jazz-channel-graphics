# Jazz channel: jazz facts from Airtable

A demo of an on-air graphic whose copy is managed in Airtable. The "Jazz Note" card shows a jazz fact in the bottom
left of the picture. It plays for 12 seconds and shows a different fact each time.

![The card during its hold](preview-frame.png)

## How it works

```
Airtable (Facts table)  --every 15 min-->  data.json on the website  --read on each play-->  Jazz Note card in Studio
     the channel team edits here           (GitHub Pages)                                   (Dynamic Overlay, HTML)
```

- Facts are only edited in Airtable.
- A scheduled job copies them into `data.json` every 15 minutes and publishes the site again.
- The card reads `data.json` each time it plays.
- Studio never talks to Airtable, and the Airtable token never reaches the page.

**Safety built in:**
- **Long facts are left out, never cut short.** The sync drops any fact that is too long or has no text and lists it in the job log.
- **Airtable down means no change on air.** If Airtable can't be read, nothing is published and the card keeps the last good copy.
- **It never airs blank.** If the page can't read `data.json`, it uses six facts built into the page.

## What's in this folder

| Path | What it is |
|---|---|
| `site/jazz-fact-card.html` | The graphic, the address Studio loads |
| `site/data.json` | The facts the card reads. Written by the sync; holds 12 sample facts for now |
| `site/demo.html` | The card over a stand-in picture, playing through every fact. For showing people, not for Studio |
| `site/examples/stress.json` | Test copy: the longest allowed fact, and a one-line fact |
| `site/assets/` | The runtime, styles, fonts (Playfair Display and Archivo, open licence) and the built-in facts |
| `sync/airtable_sync.py` | Copies the facts from Airtable into `site/data.json` |
| `sync/airtable-import.csv` | The 12 sample facts, ready to import into Airtable |
| `.github/workflows/airtable-sync.yml` | The scheduled job: sync every 15 minutes, then publish `site/` |

## Setting up Airtable (about 10 minutes)

1. **Create the base.** In Airtable, create a base from `sync/airtable-import.csv` (Add a base > Import > CSV file).
   Rename the table to **Facts**.
2. **Set the field types.**
   - Fact: Long text.
   - Off Air: Checkbox. Tick it to take a fact off air without deleting it.
   - Subject and Year: leave as single line text.
   - Checked by: optional. Use it to record who verified each fact.

   Any extra fields are ignored.
3. **Limits.**
   - Subject: up to 32 characters.
   - Year: up to 12 characters, and optional. "1959" and "1930s" both work.
   - Fact: up to 170 characters, which is three lines on screen.
4. **Optional: control the line-up with a view.** Create a view and set `AIRTABLE_VIEW` to its name. That view then decides
   which facts air and in what order.
5. **Create a token.** Go to airtable.com/create/tokens:
   - Scope: **data.records:read** only.
   - Access: **this base only**.
6. **Note the base id.** It's the `app…` part of the base's web address.

## Trying the sync on this Mac

Run it from this folder:

```bash
AIRTABLE_TOKEN=pat... AIRTABLE_BASE=app... python3 sync/airtable_sync.py
```

It prints what it wrote and anything it left out. Don't paste the token into any file.

## Publishing (needed before Studio can use it)

Studio loads HTML overlays from an HTTPS address, so the `site` folder has to be hosted. It's on GitHub Pages, in the
public repository `kenholloway-frq/jazz-channel-graphics`. The facts are public; the Airtable token never will be.

| What | Address |
|---|---|
| The graphic (enter this in Studio) | `https://kenholloway-frq.github.io/jazz-channel-graphics/jazz-fact-card.html` |
| Demo over a stand-in picture | `https://kenholloway-frq.github.io/jazz-channel-graphics/demo.html` |
| The facts it reads | `https://kenholloway-frq.github.io/jazz-channel-graphics/data.json` |

**Right now** Pages serves the `gh-pages` branch, a copy of `site/`. After changing anything in `site/`, publish it
again from this folder:

```bash
git subtree split --prefix site -b gh-pages && git push origin gh-pages
```

**To switch on the 15-minute Airtable sync:**
1. Give the GitHub login permission to publish scheduled jobs. This opens a browser page to approve:
   `gh auth refresh -h github.com -s workflow`
2. Commit and push `.github/workflows/airtable-sync.yml`. It's in this folder but not in the repository yet.
3. Add the secrets in the repository's Settings > Secrets and variables > Actions:
   - `AIRTABLE_TOKEN`
   - `AIRTABLE_BASE`
4. Switch Pages to the job: Settings > Pages > Source: **GitHub Actions**.

From then on, the job runs on every push, every 15 minutes, and on demand from the Actions tab (Run workflow).

For production, Frequency-owned hosting (S3 + CloudFront) would replace GitHub. The sync script works the same there.

## In Studio

Add a **Dynamic Overlay, HTML**, width 1920, height 1080. The address is the hosted `jazz-fact-card.html`. No Dynamic
Data mappings are needed. The card plays once each time Studio loads it and then stays clear. Trigger it By Minute or
mid-programme.

**Optional extras on the address** (useful for testing):
- `?item=3`: always show one particular fact, counting from 0.
- `?dur=15`: change the length in seconds.
- `?loop=1`: play through the facts one after another.
- `?at=5`: freeze at 5 seconds, for screenshots.
- `?data=<address>`: read the facts from somewhere else.

## Things to know

- **Timing:**
  - Changes in Airtable reach air in about 15 to 25 minutes: up to 15 minutes until the next sync, plus up to 10 minutes of GitHub Pages caching.
  - GitHub may run scheduled jobs late.
  - GitHub pauses scheduled jobs in a repository with no activity for 60 days.
- **Which fact plays:** the fact changes every minute. Two plays inside the same minute show the same fact.
- **Fact checking:** the 12 sample facts are well-documented jazz history, written for this demo. Check them before they air.
  The "Checked by" field is there for that.
- **What has and hasn't been tested:**
  - Tested locally: entrance and exit, the longest fact (170 characters fits three lines), a one-line fact, and the
    built-in fallback copy.
  - Not tested yet: playing in Studio. It's built the same way as earlier HTML overlays (same runtime, same kind of hosting).
