# Outpost Launcher

A beginner-friendly account and launch manager for **Fortnite: Save the World**, for Linux (Ubuntu/Debian) and Windows.

> Unofficial. Not affiliated with or endorsed by Epic Games.

## Features

- **Activity** – per-account quick look: active hero loadout (commander, team perk, support team, gadgets), weekly quest progress, daily quests with refresh and re-roll
- **Llamas** – today's llamas with a purchase button, plus X-ray ticket counts for each account
- **Mission Alerts** – readable mission names and rewards, Normal / 4 Player badges, mission icons, power-level sorting, and done-checkboxes
- **Ventures** – ventures level, power level and active quests
- **Social** – friends list per account
- **Accounts** – add accounts with an authorization code or exchange code, generate exchange codes, launch the game, swap hero loadouts

### Known limitations

- Friends are not sorted by online status yet (needs Epic's chat connection).
- Some quest names, gadget names and the Ventures level may be missing or rough. They are matched by guesswork and are not yet verified against real Epic data.
- Normal vs 4 Player on the Activity tab is estimated from party size.
- The Windows installer has not been rebuilt for the latest version.

## Install (Ubuntu / Debian)

1. Go to the **Releases** page and download the `.deb` file (if it comes in parts, join them: `cat outpost-linux-*.part* > outpost-launcher.deb`).
2. Install it:
   ```
   sudo apt install ./outpost-launcher.deb
   ```
3. Start **Outpost Launcher** from your app menu, or run `outpost-launcher`.

## Install (Windows)

Download `Outpost-Launcher-Setup-x.y.z.exe` from the **Releases** page and run it.

## Build it yourself

You need [Node.js](https://nodejs.org/) 18 or newer.

```
git clone https://github.com/furycancrit/outpost-launcher.git
cd outpost-launcher
npm install
npm start                          # run it without installing
npx electron-builder --linux deb   # build the Linux package into dist/
```

## Security

Login keys and device secrets are stored encrypted using your system keyring. Treat any authorization or exchange code like a password. See [SECURITY.md](SECURITY.md).

## Credits and license

Licensed under the **GNU GPL v3.0**, see [LICENSE](LICENSE).

Outpost reuses data tables and mission icons from [Aerial Launcher](https://github.com/Ciensprog/Aerial-Launcher) (GPL-3.0), and hero names from [stw_fortnite_ids](https://github.com/pirica/stw_fortnite_ids). Fortnite and all related artwork belong to Epic Games.
