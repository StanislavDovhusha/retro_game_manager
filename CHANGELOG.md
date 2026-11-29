# Changelog

All notable changes to Retro Game Manager are listed here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.1.0-rc.1] - 2026-11-29

### Added

- Covers found online: a game added without a picture gets its cover in the background. The app looks the game up in the OpenVGDB database (by the file's checksum, the disc serial or the file name) and downloads the picture from the database's link or from libretro-thumbnails. When nothing is found, a cover is drawn in the platform's colours as before. The list, the tiles and Details show "Looking for cover…" meanwhile.
- "Find cover online" in Details looks for a cover again and replaces the current one when it finds a picture.
- Settings → Covers: switch the automatic cover search off, and see where covers come from. The database (about 40 MB) is downloaded into the app's data folder on first use and checked for updates once a week; nothing is written to the card.
- Two views of a platform's games: the list (the table, as before) and tiles with covers. Switch them above the games; the choice is remembered.
- Tiles: covers keep their proportions and load as you scroll; a game without a cover gets one in the platform's colours. A slider sets the tile size, and a list sorts the tiles the same way as the table headers. A game's title, short name and tags are edited in Details.
- Keyboard in both views: arrows move between games, Enter opens Details, Delete deletes the selected game after confirmation.
- PlayStation `.img` games start in OpenEmu on macOS. The app prepares a `.cue` file and a link to the image in its own data folder (a copy only when no link can be made); nothing is written to the card. Prepared discs are reused, removed after 24 hours unused or when they take more than 5 GB, and can be cleared in Settings → Emulator.
- The colour theme can follow the system (the light or dark mode of the computer). Choose it in Settings → Appearance; new installs follow the system.
- Settings → About: the app comes with no warranty, use only games and BIOS files you legally own, the project is not affiliated with console makers, and a link to the third-party licenses. The Add game window reminds you to use legal copies. The README has Privacy and Disclaimer sections.
- The license texts ship next to the program (`LICENSE.md`, `THIRD_PARTY_LICENSES.md` and the `licenses` folder), including those of the libraries built into the image library, with a link to their source code.

### Changed

- A clearer layout: the top bar fits one row with one main action; the actions of Details come right under the game title; long paths take one line; the table keeps the size and CSV columns in view next to Details; long operations show how long they have been running.
- Replacing a cover asks for confirmation first, because the old cover is deleted.
- Keyboard: dialogs take the focus when they open, keep Tab inside and give the focus back when they close. Tooltips also open on keyboard focus.
- Better contrast in both themes: secondary text, field and button borders and status colours are easier to read; one clear keyboard focus ring everywhere.
- Online requests (cover search and the update check) name the app version and the project address and are spaced out per site.
- Test versions published with a suffix (for example `v1.2.0-rc.1`) are pre-releases and are not offered by the update notice.

### Fixed

- Drawn covers were cut at the top and bottom, hiding the platform band and code. They now fit the console's landscape cover size.
- White text on the platform cards and on drawn covers was hard to read on some platform colours (GBC, PC Engine).

### Removed

- Nothing was removed in this version.

## [1.0.0] - 2026-11-17

The first public release.

### Added

- Manage the games on the SD card of your retro handheld from a computer: Windows, macOS and Linux.
- Supported consoles: SF3000, SF3000 HD, SF3000 HD without HDMI, SF3100 and SF3500. The console model is recognized by the folders on the card.
- A grid of the card's platforms on the main screen, with the number of games on each. Pick one with the mouse or the keyboard.
- Add games by dragging them into the window: single game files, `.zip`, disc images (`.bin` + `.cue`, CloneCD `.ccd` + `.img` + `.sub`, `.ecm`). Disc images become one file the console can read.
- Optional compression of a new game into a `.zip` archive.
- Covers: add your own picture (PNG, JPG, WEBP, BMP, GIF), or let the app draw one in the colours of the platform.
- Edit a game's title, short name and tags right in the table.
- Rename a game safely: the game file, cover, saves, quick saves and the console's own lists are renamed together. If anything fails, everything is put back.
- Delete a game, or only its cover.
- Sync `filelist.csv` with the games that are really on the card, with a preview before anything changes.
- The console's game lists (`allfiles.lst`, `favorites.lst`, `recent.lst`) follow every change: added, renamed, deleted and synced games.
- Search across the games of all platforms at once.
- Start a game in an emulator on the computer: OpenEmu on macOS, RetroArch on Windows and Linux.
- A short guided tour on the first start, and useful tips when the computer does not see the card.
- A notice when a newer version is released on GitHub.
- 13 interface languages: English, Ukrainian, Russian, German, Polish, Spanish, French, Italian, Japanese, Simplified Chinese, Korean, Czech and Kazakh. The language of the system is used until you choose one.
- Backups: every list and CSV is copied to the app's own data folder before it changes. Nothing of the app is left on the card.

### Changed

- The app is now called **Retro Game Manager** (earlier test builds were called "Game Manager" and "SF3000 Game Manager"). Settings, backups and logs of those builds move to the new data folder automatically on the first start.
- Game titles and short names use English letters, digits, spaces and `- _ ( ) [ ] . & # :` only, because the console cannot show other alphabets. Older games with other characters are marked in the table and can be renamed.
- `Music` is treated as a media folder, like `Ebook`, `Photo` and `Movie`: it is never shown as a platform.

### Fixed

- A card that was removed, or whose drive letter changed, no longer leaves the app pointing to a missing folder: the choice is reset and the start screen appears.
- Console lists in another encoding, or damaged ones, are never overwritten: the app shows an error and keeps the file as it is.

[Unreleased]: https://github.com/StanislavDovhusha/retro_game_manager/compare/v1.1.0-rc.1...HEAD
[1.1.0-rc.1]: https://github.com/StanislavDovhusha/retro_game_manager/compare/v1.0.0...v1.1.0-rc.1
[1.0.0]: https://github.com/StanislavDovhusha/retro_game_manager/releases/tag/v1.0.0
