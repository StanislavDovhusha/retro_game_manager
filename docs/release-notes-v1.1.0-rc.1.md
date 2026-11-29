# Retro Game Manager 1.1.0-rc.1

> 🧪 **Release candidate.** This is a test build of version 1.1.0, published as a pre-release: the app does not offer it as an update. Please [report any problems](https://github.com/StanislavDovhusha/retro_game_manager/issues) before the final release.

Covers found online, a tiles view of your games, PlayStation discs in OpenEmu and a clearer, easier-to-read interface.

![The games of a platform in Retro Game Manager](https://raw.githubusercontent.com/StanislavDovhusha/retro_game_manager/v1.1.0-rc.1/docs/images/screenshot.png)

## What's new

- **Covers found online.** Add a game without a picture and the app finds its cover by itself: it identifies the game in the OpenVGDB database (by the file's checksum, the disc serial or the file name) and downloads the picture. When nothing is found, it draws a cover in the platform's colours, as before. **Find cover online** in Details looks again; **Settings → Covers** switches the search off.
- **List or tiles.** Show a platform's games as a table or as tiles with covers. A slider sets the tile size, the arrow keys move between games, Enter opens Details and Delete deletes the selected game after a confirmation.
- **PlayStation `.img` games start in OpenEmu** on macOS. The app prepares the disc in its own data folder; nothing is written to the card.
- **Follows your system's theme.** The light or dark mode of your computer is used until you choose a theme in **Settings → Appearance**.
- **A clearer interface:** one main action in the top bar, the actions of Details right under the game title, better contrast in both themes, and dialogs that keep the keyboard focus.
- **Fixed:** drawn covers are no longer cut at the top and bottom.
- **Legal notes** in **Settings → About** and the README, and the license texts of every bundled component next to the program.

The full list is in the [changelog](https://github.com/StanislavDovhusha/retro_game_manager/blob/v1.1.0-rc.1/CHANGELOG.md).

**Privacy:** the cover search goes online. It downloads the OpenVGDB database from GitHub (about 40 MB, once, then checked weekly) and the pictures from the sites the database points to and from libretro-thumbnails; the picture addresses contain the names of your games. Switch it off in **Settings → Covers** if you do not want that.

## Supported consoles

SF3000 · SF3000 HD · SF3000 HD without HDMI · SF3100 · SF3500

## Which file to download

| Your computer                            | File                                                                                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Windows (64-bit)                         | `Retro-Game-Manager-Setup-1.1.0-rc.1.exe` — the installer. Or `Retro-Game-Manager-1.1.0-rc.1-portable.exe`, which runs without installing. |
| Mac with Apple Silicon (M1, M2, M3, M4…) | `Retro-Game-Manager-1.1.0-rc.1-arm64.dmg`                                                                                                  |
| Mac with an Intel processor              | `Retro-Game-Manager-1.1.0-rc.1-x64.dmg`                                                                                                    |
| Linux (64-bit)                           | `Retro-Game-Manager-1.1.0-rc.1.AppImage` (any distribution), or `Retro-Game-Manager-1.1.0-rc.1.deb` for Debian, Ubuntu and Mint            |

Not sure which Mac you have? Open the Apple menu → **About This Mac**: "Chip Apple M…" means Apple Silicon, "Processor Intel" means Intel.

`SHA256SUMS.txt` holds the SHA-256 checksums of all files. To check a download:

- **Windows (PowerShell):** `Get-FileHash .\Retro-Game-Manager-Setup-1.1.0-rc.1.exe`
- **macOS:** `shasum -a 256 Retro-Game-Manager-1.1.0-rc.1-arm64.dmg`
- **Linux:** `sha256sum -c SHA256SUMS.txt --ignore-missing` in the folder with the downloaded files

## First start

The app is not signed with a paid developer certificate, so your system asks once before the first start:

- **Windows:** SmartScreen says "Windows protected your PC". Click **More info**, then **Run anyway**.
- **macOS:** drag the app to **Applications**, then right-click (or Control-click) it and choose **Open**, and **Open** again. Or try to open it once, then go to **System Settings → Privacy & Security** and click **Open Anyway**. If macOS says the app "is damaged", run `xattr -dr com.apple.quarantine "/Applications/Retro Game Manager.app"` in Terminal and open it again.
- **Linux:** make the AppImage executable (file properties, or `chmod +x Retro-Game-Manager-1.1.0-rc.1.AppImage`) and start it. The `.deb` installs with `sudo apt install ./Retro-Game-Manager-1.1.0-rc.1.deb`.

Updating from 1.0.0? Install the new version over the old one; your settings and backups stay.

> 💡 Back up your SD card from time to time — it takes a few minutes and keeps your games and saves safe.

## Support the project

If Retro Game Manager saves you time, you can support it on [Ko-fi](https://ko-fi.com/stanislav31259). Donations are voluntary and help me spend more time on the project. A ⭐ star on [GitHub](https://github.com/StanislavDovhusha/retro_game_manager) helps other players find it.

Found a problem? [Open an issue](https://github.com/StanislavDovhusha/retro_game_manager/issues).

---

Retro Game Manager is free software under the GNU General Public License v3.0 or later. Use only games and BIOS files you legally own.
