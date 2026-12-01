# Bookmark Hub

A Mac app for the links you want to keep. Save a link, file it under one or more categories, and open it in your browser with a click. You can add links from Raycast, Alfred or any script without opening the app.

Your bookmarks live on your Mac. Nothing is sent anywhere unless you turn on sync, and then only to a file or a private GitHub repository you choose.

Built with Electron and React. It started as a rebuild of a Glaze app, and it still reads that app's data and writes the same backup format.

## Features

- **Quick saving.** Paste a link and the title is fetched from the page.
- **Categories.** A bookmark can be in several categories. "Roadmap" and "Roadmaps" count as the same name, so you don't end up with both.
- **Tidy up.** Rename a category, merge one into another (similar names are listed first), or delete it without losing its bookmarks.
- **Search.** Search titles, links and category names. You can also filter the category list.
- **Add from anywhere.**
  - The included Raycast script command: `https://example.com ~Reading ~Ideas | My title`.
  - A `bookmarkhub://` link, which Alfred, a terminal or any script can open.
- **Browse from Raycast.** An optional Raycast extension searches and opens your bookmarks without opening the app.
- **Sync and backup.**
  - A JSON file kept up to date in iCloud Drive or Dropbox.
  - Backups to a private GitHub repository.
  - Export and import.
  - Daily local copies.

## Requirements

- macOS (Apple silicon or Intel)
- Node.js 22.6 or newer, to build

## Install

There are no prebuilt downloads yet, so you build it yourself:

```sh
git clone <this repository>
cd bookmark-hub-app
npm install
npm run install-app      # builds the app and puts it in /Applications
```

To try it without installing, run `npm start`.

## Using it

### Adding bookmarks

Click **+** or press ⌘N.

- **Title.** Leave it blank and it is fetched from the page. If the page has none, the site name is used.
- **Categories.** Tick existing ones, or type a new name and press Return. A new bookmark goes into the category you're viewing.

### Opening and organising

- **Open.** Click a bookmark to open it in your default browser.
- **Bookmark menu.** Right-click a bookmark, or use its **⋯** button, to copy the link, edit it or delete it. You can undo a delete from the message that appears.
- **Category menu.** Right-click a category for Rename, Merge Into and Delete. Deleting a category keeps its bookmarks.
- **Sorting.** The A–Z button next to "Categories" switches the sort order.

### Adding from Raycast, Alfred or a script

#### Setting up the Raycast "Add Bookmark" command

Raycast runs script commands from folders you choose. Set it up once:

1. **Install the app.** Run `npm run install-app`, so `bookmarkhub://` links open `/Applications/Bookmark Hub.app`.
2. **Choose a folder for scripts.** Any folder works, for example `~/Documents/Raycast Scripts`. If Raycast doesn't watch it yet:
   - Open Raycast Settings (⌘,) and go to Extensions.
   - Click **+**, then **Add Script Directory**, and pick the folder.
3. **Save the script there.** In Bookmark Hub, open Settings > Raycast, click **Install…** and save `add-bookmark.sh` into that folder. To do it without the app instead:

   ```sh
   cp raycast/add-bookmark.sh ~/Documents/Raycast\ Scripts/
   chmod 755 ~/Documents/Raycast\ Scripts/add-bookmark.sh
   ```

   If there is already an `add-bookmark.sh` in the folder, replace it. Raycast picks up the change straight away.
4. **Use it.** Open Raycast, type "Add Bookmark", press Tab, then type the link:

   ```
   https://example.com ~Reading ~Wish list | My title
   ```

   - Each `~name` files the link under that category. A category that doesn't exist yet is created.
   - `| title` sets the title. Without it, the title is fetched from the page.
   - The categories and the title can come in either order.

**If the link opens the wrong app.** This can happen after moving from the Glaze version, or after running a build from `dist/`. Tell macOS which copy handles `bookmarkhub://`:

```sh
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
"$LSREGISTER" -u "dist/Bookmark Hub-darwin-arm64/Bookmark Hub.app"   # forget the build copy
"$LSREGISTER" -f "/Applications/Bookmark Hub.app"                    # use the installed app
```

To check that it works, run `open "bookmarkhub://add?url=https://example.com"`. Bookmark Hub should come forward with the new bookmark at the top.

**Anything else.** Open a `bookmarkhub://` link from Alfred, a terminal or a script:

```sh
open "bookmarkhub://add?url=https://example.com&title=Example&category=Reading&category=Ideas"
```

Only `url` is required. Repeat `category=` to add the link to more than one category.

**Browsing in Raycast.** The extension in `raycast/browse-bookmarks` lists your bookmarks in Raycast, with a category filter. To use it, run this in that folder:

```sh
npm install
npm run build
```

### Shortcuts

⌘N new bookmark · ⇧⌘N new category · ⌘F search · ⌘1 All Bookmarks · ⌘2 Uncategorized · ⇧⌘S sync now · ⌘, settings

## Sync and backup

Everything is set up in Settings.

- **Sync file.**
  - Choose a JSON file, ideally in iCloud Drive or Dropbox. Every change is written to it straight away. You can also have it rewritten every 5, 15, 30 or 60 minutes.
  - Sync only writes the file. To bring in bookmarks from another Mac's file, use Import.
- **GitHub.** Connect through the [`gh` CLI](https://cli.github.com/) or with a fine-grained token.
  - Back Up Now writes `bookmarks.json` to a private repository under your account or one of your organizations. The repository is created if needed.
  - Public repositories are refused.
- **Export and import.**
  - Export saves a JSON file of your bookmarks and categories.
  - Import adds only what is new. Bookmarks are matched by link and categories by name.

## Privacy

- **Your bookmarks.** Everything is in `~/Library/Application Support/Bookmark Hub/`:
  - The library itself is `bookmark-hub.json`, which the Raycast extension also reads.
  - 14 daily copies are kept in `backups/`.
- **Your GitHub token.** If you use one, it is encrypted with the macOS keychain and kept in a separate file. It is never written in plain text.
- **What it fetches from the web.**
  - The pages you save, to read their title.
  - Site icons from Google's favicon service, which sees each bookmark's domain name.
  - GitHub, if you connect it.

## Coming from the Glaze app

When the library is empty, the main window offers **Import from Glaze**. It is also in Settings > Backup.

- **What it brings over.** Your bookmarks and categories, keeping their dates, plus your sync file, auto-sync schedule and GitHub repository name.
- **What changes in Glaze.** Nothing. The Glaze app's data is only read. Running the import again adds only what's new.
- **GitHub.** You need to connect again, because Glaze's sign-in can't be reused.
- **Raycast.**
  - Install the "Add Bookmark" script command again from Settings, since the old one opened the Glaze app.
  - Rebuild the Browse Bookmarks extension from `raycast/browse-bookmarks`, since it now reads this app's file.
- **Sharing the sync file.** If both apps stay open with the same sync file, each one writes its own library to it, so the file shows whichever app changed last. Neither app reads the file back, so neither library is affected.

## Development

```sh
npm start              # build and run
npm run typecheck      # TypeScript
npm test               # unit tests, including the Raycast script
npm run package        # build the app into dist/
npm run install-app    # package, then install or update /Applications/Bookmark Hub.app
```

The end-to-end test runs the real app against a fake web, a fake GitHub and fake Glaze data, so it never touches your bookmarks:

```sh
npm run e2e
# To test a packaged build: BH_BIN="dist/Bookmark Hub-darwin-arm64/Bookmark Hub.app/Contents/MacOS/Bookmark Hub" node test/e2e.mjs
```

### Layout

| Folder | What's in it |
| --- | --- |
| `src/main` | The Electron main process: storage, sync, GitHub, page titles, `bookmarkhub://` links, menus |
| `src/renderer` | The React interface (state in zustand), for the main window and Settings |
| `src/shared` | Types, category-name matching and import merging, used by both sides |
| `raycast` | The "Add Bookmark" script command and the Browse Bookmarks extension |
| `test` | Unit tests and the end-to-end test |
