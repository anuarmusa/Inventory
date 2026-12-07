# Build decisions

Decisions made while building v1 ([`docs/spec/v1.md`](spec/v1.md)) that the spec left open. One section per slice, newest last. Each entry says what was chosen and why, so it can be revisited.

## Before this log (slices #19–#29)

- **Phone storage**: the phone keeps the server's rows as JSON in one `server_rows` table, so a server column added later needs no phone migration. Unsent Actions sit in `unsent_actions`, in the order they were taken.
- **One sync = push, pull, then one local save** that stores rows and drops accepted Actions together. If the pull fails, the Actions are pushed again later; the server ignores repeats.
- **Removed phone reconnecting as a new Device**: its Unsent Actions move to the new Device instead of being stuck.
- **Shopping list ticks** stay on the phone (not Actions) and clear when the Supply leaves the list.
- **Scan basket**: lives in memory only; Put away checks every Action before recording any. New Supplies get no Category or minimum; their usual Location is where their first line goes.
- **Review allows changing how many**, for scans that went wrong.
- **Undo toast**: the sync after Save waits for the toast (6 s), so Undo drops the Unsent Action and nothing reaches history.

## Undo and Correction (#26)

- **Exact reversal from what was recorded.** Each Undo stores the inverse of what it changed (Batch quantity changes and column values), so undoing an Undo restores the original exactly and Corrections chain.
- **`actions.reversed_by_action_id`** marks an Action reversed while that Undo/Correction stands. It is cleared when the Undo is undone. **`actions.changed_seq`** lets phones pull old Actions again when an Undo changes them.
- **The pull now carries Device names** (`devices`: id and name, every time) for "Undone by Kitchen phone, 18 Nov".
- **What can be undone**:
  - used, Stocktake, added a Batch, thrown away, moved (Batch or Asset), Disposed, deleted, and created (which hides it);
  - Barcode moved, and Mismatch resolved (which reopens it).

  Merge can't be undone. Detail edits, Barcodes attached, Labels and maintenance are fixed by editing again, so the server skips their Undo quietly.
- **A later Stocktake wins**: the Undo or Correction is recorded and marks the original, but amounts stay as counted.
- **Undoing "added a Batch"** removes what's left. The part already used becomes a shortfall Mismatch raised by the Undo.
- **Correction must keep the Action's type.** The app's **Fix** changes the amount only (used, Stocktake, added, thrown away). "Milo, not rice" is supported by the server, but the app has no screen for it yet.
- **History shows originals only.** Undo and Correction entries appear on the original as "Undone by …" / "Fixed: 3, not 2", following the chain to the Correction that stands. An undone entry offers **Bring back**, which undoes the Undo.
- **Unsent Undo/Correction** are replayed on the phone from the server's recorded result. An Undo of an Undo shows once the server has applied it.
- **Put away also gets the Undo toast**, which drops every Action it recorded.
- **Asset History** is computed by the same code; it shows once the Asset page exists ("Assets and Locations in the app").

## Mismatch fixes and Merge (#25)

- **Fixes per Mismatch** (spec §4.4):
  - **Shortfall:** Count it (a Stocktake screen, then resolved as counted) or Accept.
  - **Skipped Action:** Accept, or "Redo it on another Supply". Redo is only offered when the Action was a "used" or Stocktake on a Supply that is gone; other skipped Actions are only accepted.
  - **Barcode on two Supplies:** Keep on the first, Move to the other (`barcode.moved`), or Merge the two.
  - **Blank label attached to two things:** only "Keep it there". There is no Action to move a Label to another thing, and Replace Label belongs to the dashboard (#34).
- **Merge** asks which Supply keeps everything, shows each one's amount (duplicates often share a name), and confirms with "This can't be undone".
- **Possible duplicate**: another live Supply with the same name, ignoring case and spaces. It shows as a hint on the Supply page with a link to Merge. It is not a Mismatch.
- **Resolved Mismatches stay in history**: the Needs checking screen lists the last 20 under "Checked", with how each was resolved.
- **The Count it screen** (`/count/[supplyId]`) is a plain Stocktake of one Supply, so the Location page's "Count what's here" (#30) can reuse it.

## Assets and Locations in the app, and editing (#30)

- **Ways in from Home**: a row of links (Supplies, Assets, Recent activity, Settings) under the Scan button. The Supplies and Assets lists have search and a "+ New" button. Asset value is not shown on the phone (spec §6.1).
- **Count what's here** lists the Supplies kept at that Location. Each opens the one-Supply Stocktake, and the screen says a count sets the Supply's whole amount wherever it's kept, because a Stocktake is per Supply (spec §4.3).
- **Forms send only what changed** (`supply.edited` / `asset.edited` with changed fields), since detail edits are last-writer-wins per field. Saving with nothing changed records nothing.
- **Delete vs Dispose**: Delete (for mistakes) sits at the bottom of the edit form and explains that it hides the thing and can be undone. Dispose is on the Asset page with reasons Sold / Thrown away / Broken / Given away, or a typed reason, dated today.
- **Log maintenance** is dated today, with an optional cost in RM. Money is typed as "2899", "2,899.50" or "RM 85" and stored in sen.
- **Dates in forms** are typed day/month/year, with no date-picker library (none is installed, and adding one needs a native rebuild).
- **Settings** holds Locations and Categories (add, rename, delete only when empty, with a message saying what's in the way) and links to Unsent changes. The household Near-expiry default stays at 7 days: no Action changes it in v1.
- **Photos** show as a count on the Asset page until "Photos: upload, cache and resize" (#31).

## Labels in the app (#32)

- **A Blank label is any `INV1:` code linked to nothing**, including codes the household has never seen. Printed sheets of blank Labels aren't recorded anywhere until one is attached, and `label.attached` creates the Label on the server.
- **Scanning a Label opens its page from the camera.** The basket stays in the scan screens underneath, and the camera ignores what it sees while a page is on top, so it doesn't open the same Label twice.
- **A retired Label** shows "This Label was replaced. Use the new Label on this thing." on the camera screen, rather than opening the thing.
- **"No Label yet"** on Asset and Location pages adds "scan a Blank label to attach one", because attaching starts from the scan.
- **Attach to a new Asset** opens the new-Asset form, then records `asset.created` and `label.attached` together.

## Photos: upload, cache and resize (#31)

- **Server**:
  - `PUT /photos/:id` takes the photo as `image/jpeg` and needs the Device key. It is limited to 5 MB, far above a resized photo. A repeat upload is accepted without rewriting the file.
  - `GET /photos/:id` is open on the LAN, like the rest of the dashboard API, so the web can show photos.
  - Files are stored as `<photos folder>/<id>.jpg`, with `PHOTOS_DIR` defaulting to `apps/server/photos` (git-ignored) on the dev PC and `/data/photos` in the image. The dev Compose file keeps `/data` in an `app-data` volume; the production `/srv/inventory` mapping comes with the deployment tooling (#38).
- **Phone**:
  - It takes or picks a photo (`expo-image-picker`), resizes it to 1600 px on the long edge (never upscaling), saves it as JPEG at 0.8 quality (`expo-image-manipulator`), keeps it in the documents folder, and queues its id in `app_meta.pending_photos`.
  - The Action naming the photo is recorded at once. The file uploads after each successful sync, oldest first, and stops at the first sign of being away.
  - Other phones download a photo on first view into the cache folder. Away from home, an uncached photo shows a "Photo at home" placeholder.
- **Where photos appear**: Asset photos and the receipt photo, on the Asset page. Barcode photos (from new products) aren't taken in v1; the field stays empty.
- **Two phones adding photos to the same Asset at once**: `photoIds` is a detail edit, so the last one to arrive wins and the other photo is dropped from the list (the file stays on the server). This is rare in a household, and accepted for v1.
- **New native modules** (image picker, image manipulator, file system) mean the next APK build is needed before photos work on a phone.

## App updates (#36)

- **The banner's "what's new"** comes from `latest.json`'s `notes`, now carried in every sync answer (`app.notes`), so there is still no separate polling.
- **Every sync reports the app version.** The push already sent it; pulls now send an `x-app-version` header and the server records it. A phone that only ever pulls still shows its version in the Device list, which already flags out-of-date Devices.
- **The phone remembers the last reported versions** (`app_meta.app_versions`), so the banner shows offline after a restart. "Later" dismisses one version only; the next version shows again.
- **Red "Update needed to sync"** shows when this app is below the reported minimum, or when a push was refused as too old. It can't be dismissed, and it explains that changes wait on the phone.
- **Update**:
  1. Syncs first (only when the server still accepts this version).
  2. Downloads `/apk/download` into the cache folder.
  3. Opens Android's installer with a content URI (`expo-intent-launcher`, `REQUEST_INSTALL_PACKAGES`).

  The first time, a note explains Android's "Install unknown apps" switch. If the download fails, the app points to the download page as the fallback.
- **New native module** (`expo-intent-launcher`) and a new permission, so the next APK build is needed before Update works on a phone.

## Alerts: daily summary notification (#37)

- **Planned ahead, not computed at 09:00.** Android doesn't reliably run app code in the background at a set time. So whenever the phone's data changes (it waits 3 s for a sync or basket to settle), it works out Low stock and Near expiry with the shared rules (the same lists as Home) and schedules one local notification for the next 09:00 with what's new. If nothing is new, it cancels it. There is no server involvement.
- **"New"** means not yet in a summary whose 09:00 has passed. Something that stops being Low stock or Near expiry is forgotten, so it counts as new if it comes back. Replanning before 09:00 doesn't count the pending summary as sent.
- **Text**: title "2 Low stock, 1 Near expiry"; body "Low stock: Jasmine rice (1 left), …. Near expiry: Fresh milk (in 2 days)." Up to four names per kind, then "and N more".
- **Permission** is asked the first time there is something to tell, not at first launch.
- **Limit**: if the phone isn't opened for days, the 09:00 summary reflects what it knew when it was last open. That's acceptable, since Alerts are about the phone's own data.
- **New native module** (`expo-notifications`), so the next APK build is needed.

## Web dashboard (#33)

- **One set of view rules for phone and web.** The phone's pure view code moved to `packages/shared/src/view`: the local view and replay, Home's lists, Action descriptions, Needs checking, History, the forms, Supply details and dates. The dashboard computes exactly what the phones show, from the same rows.
- **The dashboard is a Device.** `POST /web/actions` records Actions as the "Dashboard" Device (a fixed id, created on first use, whose key is never usable), on the server's clock. Its changes show in History as "Dashboard" and can be undone like a phone's. `GET /web/state` returns the full snapshot (same as a first pull) plus the footer details. Both are open on the LAN, like the rest of the server (no login in v1).
- **Refreshing**: the dashboard reloads every 30 s and after each change. It does not stream.
- **Layout (variant A)**: Needs checking across the top only when Mismatches are open; a 2×2 grid (Shopping list, Near expiry, Low stock, Assets with the total for Assets still owned); Recent activity in a sidebar with Device, time and Undo / Bring back.
- **Fixes on the web**: Count it opens an inline count box, Redo opens a Supply picker, and Merge confirms with the browser's dialog ("This can't be undone").
- **Shopping list ticks** are kept in the browser (`localStorage`), like a phone keeps its own.
- **Editing**: Supplies, Assets, and Locations & Categories pages with the same forms and rules as the phone (only changed fields sent; Delete hides and can be undone; Locations and Categories delete only when empty). Moving, maintenance and Dispose stay on the phone's Asset page.
- **Footer on every web page** (download page included): "Server v0.1.0" from the server package's version (`SERVER_VERSION` overrides), and the last backup from `BACKUP_STATUS_FILE` (written by the backup script, #38). The badge is red when the backup failed, and says "No backup yet" when there is none.
- **Dashboard styles are scoped under `.dash`**, so they don't restyle the download page; colours moved to a shared `theme.css`.

## Label printing from the dashboard (#34)

- **The PDF is made in the browser** with `jspdf`. QR codes are drawn as filled squares from `qrcode`'s module grid (error correction M), so they print sharp on any printer.
- **Sheet geometry**: A4 with 3 × 7 labels of 63.5 × 38.1 mm, the common 21-up layout (left margin 7.2 mm, top margin 15.15 mm, column pitch 66.04 mm). The QR is 30 mm. Labels fill across then down; a job longer than the sheet carries on to new pages starting at position 1.
- **Label contents**: an assigned Label shows the QR, the thing's name (bold, up to 4 lines) and the code in small print; a Blank label shows the QR and a large code. The Location isn't printed.
- **New codes are linked before the PDF is made.** "Print Labels for N new things", and Print on a thing with no Label, record `label.attached` as the Dashboard first, so a stuck-on Label always opens its thing. Blank labels are not recorded; they become Labels when a phone attaches them.
- **Codes** are 5 characters from 0–9 and A–Z without I, L, O and U, never one already used (retired ones included).
- **Reprint** prints the same code and records nothing. **Replace** records `label.replaced` (a new code on the same thing; the old one is retired).
- **Print dialog**: a number box and a clickable sheet map. Positions before the start are greyed (already used), and this job's labels are filled.
- **Print entry points** are all on the new Labels page: the list there covers every Asset and Location. The dashboard has no Asset or Location detail page in v1.

## Deployment tooling (#38)

- **One `compose.yaml` for production, with the dev settings in `compose.override.yaml`**: Compose merges the override automatically on the dev PC, and the deploy script copies only `compose.yaml` to the server. The override replaces ports and volumes (`!override`), so dev doesn't also publish port 80.
- **Paths are settings with production defaults** (`DATA_DIR=/srv/inventory`, `BACKUP_USB_DIR=/mnt/inventory-usb`, `HTTP_PORT=80`). This also let the server tooling be tested on the dev PC in a scratch folder.
- **The app image carries the PostgreSQL 17 client** (from the PostgreSQL apt repository; `pg_dump` must be at least the server's version), so backups run inside the app container.
- **The nightly 03:00 backup is a timer in the app**, not host cron: nothing to set up on the server, and it uses the container's `TZ`.
- **The USB copy needs a marker file** (`.inventory-backups`, put there by the setup wizard). Without it the drive is treated as not mounted: the local backup is still made, and the dashboard footer shows "USB drive not mounted" in red.
- **Start**: wait for the database, back up as `start-<version>`, migrate, serve. When migrations change the schema, `backups/migrated-<version>.json` records the backup to roll back to. A failed migration writes `MIGRATION_FAILED` and exits, and later restarts stop straight away instead of looping through backups. Rollback clears it.
- **Restore replaces the whole database** (drop, create, `pg_restore`), so tables a newer version added don't linger. It then sets a new **restore epoch**: every pull carries it, and a phone that sees a new one forgets what it pulled and takes everything again, keeping its Unsent Actions. Without this, phones would keep rows the restored server no longer has, because sequence numbers rewind.
- **Versions**: deploy bumps the patch version (or `--version`) and the Android version code, and sets the same version on the app, the mobile package and the server package (shown in the footer). The server's `.env` keeps `APP_VERSION` and `PREVIOUS_APP_VERSION`. The last two images and APKs are kept.
- **Deploy needs `DEPLOY_HOST`** in the dev PC's `.env` and uses the built-in OpenSSH `ssh`/`scp` (key from the setup wizard). It doesn't commit the version bump; it reminds you to.

## First server setup wizard and APK signing key (#39)

- **The wizard runs on the dev PC** (`scripts/setup-server.sh`, in Git Bash) and does the server's part over SSH wherever it can: Docker, folders, `.env`, ufw, the USB drive, deploy, test restore. Only the router reservation and installing `openssh-server` need hands on the router and the server's keyboard.
- **Its stages follow #39 and spec §11.** It writes `SERVER_USER`, `SERVER_IP`, `DEPLOY_HOST`, `ROUTER_URL`, `LAN_SUBNET`, `USB_PARTITION`, `INVENTORY_KEYSTORE` and `INVENTORY_KEY_ALIAS` to the dev PC's `.env`, so a re-run offers them as defaults.
- **Docker** is installed with Docker's official install script (`get.docker.com`), and the user is added to the `docker` group.
- **The database password** is generated (48 hex characters), written only to `/srv/inventory/.env` on the server (mode 600), and shown once for the password manager.
- **ufw**: deny incoming by default; allow ports 22 and 80 from the home network only (default: the server's /24). The wizard warns and confirms first, since a wrong network would cut SSH off.
- **USB drive**: formatted as ext4 only after a typed confirmation, mounted by UUID with `nofail` (the server still boots without it, and backups then show "USB drive not mounted"), and marked with `.inventory-backups`.
- **Release key**: RSA 4096, valid 100 years, alias `inventory`, at `~/.inventory/inventory-release.keystore`. The password is never stored: `build-apk` asks for it (or reads `INVENTORY_KEYSTORE_PASSWORD` from the environment), and the `with-release-signing` config plugin passes it to Gradle through environment variables.
- **`pnpm run deploy` refuses a debug-signed APK** (`--require-release-key`): one on the phones would force an uninstall once the real key arrives. A plain `pnpm build:apk` still falls back to the debug key, for trying things out.
- **The off-server copy of the key** goes into the dev PC's pulled-backups folder, with a reminder to keep that folder off the PC too.
- **The Windows Firewall rule** ("Inventory dev": TCP 3000, 5173 and 8080, private networks only) is added through an elevated PowerShell prompt.

## Clearer New Supply naming (after the first trial)

The first trial produced a Supply named "Gaint" (a shop's name) counted in "5.70" (a price), for a can of Campbell mushroom soup.

- **A new Supply's name starts from the product's name**, without its pack size ("Kuih bangkit 300g" → "Kuih bangkit"), instead of whatever was typed in the Supply search box.
- **The field is labelled "Item name"**, with the hint "What you call it at home, any brand… The name on the pack stays with the barcode." "Supply" stays the term everywhere else.
- **Counted in** offers one-tap units (pieces, packs, bottles, cans, boxes, bags, rolls, sachets), with a box for any other word.
- **A unit must contain a letter**: "5.70" is refused with "not a number (prices and weights don't go here)". This applies on the phone and on the dashboard; the shared `supplyProblems` enforces it.

## A brighter, more polished look (after the first trial)

The first trial found the app and the dashboard plain, and the big Scan button on Home not pulling its weight.

- **One palette** for both: brand teal (`#0e8a6a` → `#14b08a`), with amber for Low stock, rose for Near expiry, blue for To buy and purple for Assets. Pages use a soft grey background (`#f3f6fa`) with white rounded cards and gentle shadows.
- **App**:
  - A bottom tab bar (Home, Supplies, Assets, Activity, Settings) with Ionicons (`@expo/vector-icons`).
  - Home has a gradient header with a greeting, the sync status as a pill (tap to sync, long-press for unsent changes), and a round camera button. The big Scan block is gone, but **scanning stays**: it's how products are added and used, and the camera button opens it.
  - Home's tiles are colourful with icons, followed by a "Your household" summary and the last three Actions.
  - Lists are cards with an icon and a coloured pill, the Connect screen has a brand mark, and the gradient comes from `expo-linear-gradient`.
- **Dashboard**:
  - A gradient sidebar with icons (`lucide-react`) and a greeting.
  - Four summary cards: To buy, Low stock, Near expiry and Asset value.
  - An icon on each card heading; Recent activity with the device and time on one line.
  - Gradient primary buttons and pill buttons for Undo and Edit.
  - On narrow screens the sidebar becomes a top bar.
  - The download page gets a gradient header and card steps.
- **The dashboard's own Device is no longer listed under "Phones connected"**, which had offered to remove it.
- **New native module** (`expo-linear-gradient`), so the next APK build is needed to see the app's new look.

## Deploying with GitLab CI

An alternative to `pnpm run deploy` for a server that runs its own GitLab Runner (`.gitlab-ci.yml`, README "Deploying with GitLab CI").

- **A shell-executor runner on the app server itself** builds the image where it runs, so there's no registry. Pushing to the default branch deploys.
- **Tests run in a `node:24-slim` container** with a throwaway `postgres:17` per job. The checkout is copied into the container, not mounted for writing, so no root-owned files are left in the runner's build folder.
- **Image tag `<server version>-<commit>`**, also baked into the image as `SERVER_VERSION`. `start.sh` uses it to name the migration rollback point, so `rollback.sh` finds the right backup for CI-built versions.
- **`scripts/ci-deploy.sh`** keeps `pnpm run deploy`'s `.env` conventions (`APP_VERSION`, `PREVIOUS_APP_VERSION`) and waits for the health check, so a failed start or migration fails the pipeline.
- **No APKs in CI** (that needs the Android SDK and the release key); they're copied to `/srv/inventory/apk/` by hand.

## Connect to another server, and a glass theme (0.2.0)

After moving the server to a new address, a paired phone had no way to switch: Settings only showed the server, and a pairing link for another server was ignored.

- **"Connect to another server"** is in Settings under "This phone". A "Connect this phone" link for a different server opens the same screen and carries its code on to naming the phone.
- **The phone forgets everything from the old server**: pulled rows, unsent Actions, photos, the 09:00 summary and both Device keys. It pairs with the new server as a new Device. Unsent Actions belong to the old server's history, so they aren't carried across. The screen warns about them and offers "Sync now" first.
- **The step joins the sync engine's queue**, so a sync that's still running can't write the old server's rows back afterwards.
- **Theme from the app icon**: sky blue (`#1273de`, gradient `#0a5fcc` → `#64b2f8`) on a pale blue page (`#eaf4fe`). Cards are frosted glass: translucent white with a bright rim. On Android, glass has no elevation shadow, which would show through as a grey smudge; only the solid primary button keeps a soft blue glow.
- **The main tabs sit on a soft blue gradient** that shows through the cards. The tab bar is translucent, with a tint behind the open tab. To buy and Locations use cyan, so they stand apart from the brand blue.
- **The web dashboard kept its teal look** at first; it follows in the next section.

## The dashboard matches the app's glass blue theme

The web pages still wore the old teal after the app moved to sky blue, so the two looked like different products.

- **Same tokens as the app** in `theme.css`: sky blue `#1273de`, cyan for To buy and Locations, the same amber, rose and purple, and frosted glass (`--glass`, `--glass-edge`) on a pale blue wash (`--page-wash`, fixed behind the page).
- **The sidebar and the download page's header** use the app's brand gradient (`#0a5fcc` → `#64b2f8`) with two translucent bubbles, like the Home header.
- **Cards, summary cards and the Recent activity panel are glass**: translucent with a bright rim and `backdrop-filter` blur. Inputs and the label sheet stay solid, so they read as things to type into or print.
- **Buttons** keep the gradient, now blue, with a soft blue glow; ghost buttons are glass.
- **Dark mode** gets a deep navy version of the same look rather than plain greys.
- **CSS only**: no markup or behaviour changed, so the existing tests cover it. The page also sets `theme-color` to the brand blue.

- **The web dashboard keeps its teal look** for now.

## Reading receipts: the server side (#70)

- **Photos travel inside the read request** (`POST /receipts/read`, JSON with 1–3 base64 photos) instead of going through the photo upload first. The photo store is write-once and doesn't know which Device uploaded what, so deleting receipt photos would have needed new bookkeeping; never storing them is simpler and keeps "nothing about the Receipt is kept" true by construction.
- **Supplies are shown to the model as S1, S2…**, not by id, so it never has to copy a UUID; the server maps them back. An unknown reference becomes a new Supply.
- **The server cleans up every reply** before the phone sees it: whole quantities of at least 1, weighed items at 1, a unit that is a word (never "400g"), exactly one of Supply or new Supply on goods, and **one line per Supply** (bought twice, or the same new Supply suggested twice, is merged and quantities added), so the phone never creates the same Supply twice.
- **`OPENAI_REASONING_EFFORT`** (optional): with gpt-5 at its default, the two-photo mock receipt took 64 s and about 7,800 output tokens; at `low`, 20–36 s and about 3,000–5,400, with the same lines found. It is left out of the request when unset, since models without reasoning reject it.
- **Tested with synthetic receipts** from made-up shops (supermarket over two overlapping photos, a pharmacy, a faded tilted minimart, a restaurant bill) rendered by headless Chrome. All goods found, extras skipped; the restaurant bill gives "no goods". A quantity printed ambiguously (the same item on two lines) came out as 2 one run and 3 the next, which the review screen lets the household fix.
- **`test-receipts/` is kept out of git and out of Docker images**, since real receipts show card digits.


## Reading receipts: the phone (#71)

- **"Read a receipt instead"** sits on the scan screen's panel while the Basket is empty. It shows when the last pull said `receiptReading: true`, remembered on the phone so it also shows away from home, where reading then explains that receipts are read at home. It needs the camera screen, so the camera permission must be granted first.
- **Photos stay in memory**: resized to 1600 px like every photo, sent inside the read request, never queued for upload or kept in the photos folder. The resized copy is deleted as soon as its bytes are read.
- **Matched lines need no question** (apart from expiry); each one has "Not X? Change the Supply" on the review. **Suggested new Supplies get one confirm screen**: the Supply picker opens with the suggestion filled in and already chosen, so "Next" accepts it as is.
- **"No dates for any of these"** shows on the expiry question whenever more than one line still waits for a date, in scanned baskets too.
- **A Receipt's Basket takes no scans**: back on the camera it says so, with "Back to the receipt". The review has "Cancel" instead of "Scan more".
- **Skipped lines** (not goods, or marked "It's an Asset") are listed under "N lines skipped" on the review, each with "Bring back", which asks for its Supply like any unconfirmed line. Assets get a note to add them by hand.

## Reading receipts: after the first phone trial

A first try with a real supermarket receipt (20 goods lines) found:

- **3 photos weren't enough** for a long receipt: now up to **5** (`MAX_RECEIPT_PHOTOS`); the server's body limit follows it.
- **Long screens didn't scroll on Android.** Twelve screens gave their ScrollView's content the full-screen style (`flex: 1`), which pins it to the screen's height so Android clips the rest. They now use `ui.scroll` (`flexGrow: 1`); a test fails if any screen goes back to the old pattern.
- **The review was hard to use with many lines**, and Put away stayed disabled while any line lacked a Location (a new Supply has no usual one), so lines that were already set looked stuck. The review now:
  - says how many lines are ready and how many need a Location;
  - lists the lines that need one first, with **one picker to place them all**;
  - shows each line as a compact card (name, how many, receipt text, Location and expiry), opened with a tap to change its Location or Supply, remove it, or mark it as an Asset;
  - **puts away the ready lines** and keeps the rest in the Basket, with a toast saying how many are still waiting. New Supplies and Locations are created with the first lines that use them.
- **Screen tests** with React Native Testing Library now cover the review (scrolling, placing all at once, partial Put away, removing a line, skipped lines) and the receipt screen (5 photos, the OpenAI note, away from home, unreadable).
