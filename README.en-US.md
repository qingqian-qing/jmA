# <img src="jm/public/favicon.png" width="36" alt=""> jmA

[Download Android ARM64](https://github.com/qingqian-qing/jmA/releases/latest) · [Source](https://github.com/qingqian-qing/jmA) · [GPL-3.0](LICENSE)

jmA is a third-party client built with Tauri, React and Android Media3. The home page switches between JM and AcFan, while the bottom search is dedicated to JM comics. The Android package name is `jm.qian`.

The navigation, home, video detail, settings, library, player controls and visual system are independently designed and implemented by jmA. Other open-source projects are used only for API compatibility, protocol and interaction research; their interface assets are not reused.

## Features

- **JM**: login, search, detail, reading, favorites, history, cache, reading progress and export.
- **AcFan**: home recommendations and categories, video detail, episodes, comments, community posts and keyword search, login, favorites, history and downloads.
- **Library**: unified JM favorites/history/cache and local AcFan favorites/history/downloads; signed-in AcFan accounts can view read-only cloud likes and browsing history.
- **Player**: native Android Media3 playback with HLS and AES-128, speed, episodes, resume, lock, long-press 2x, brightness/volume/seek gestures, aspect ratio and landscape fullscreen.
- **Settings**: appearance, reading, video, network/proxy, cache/backup, dual accounts, updates and source information.
- **Updates**: checks GitHub Releases at startup and shows a dismissible update banner.

## Install

Android ARM64 builds are published on [Releases](https://github.com/qingqian-qing/jmA/releases). CI currently uses a temporary signing key; back up local data and uninstall an older build if the signatures differ.

## Development

```bash
cd jm
pnpm install
pnpm exec tsc --noEmit
pnpm build
```

Android builds run through the `android-release` GitHub Actions workflow.

## License and attribution

jmA is released under **GPL-3.0**; see [LICENSE](LICENSE).

The codebase originates from [alexsunxl/jm-tauri](https://github.com/alexsunxl/jm-tauri) (GPL-3.0) and its modified version [qusuan85-dev/jm-tauri-darkmode](https://github.com/qusuan85-dev/jm-tauri-darkmode). Upstream copyright and license attribution are preserved. The current jmA interface, feature set, AcFan integration, native player and library are independently developed.

Protocol and interaction research referenced:

- [hect0x7/JMComic-Crawler-Python](https://github.com/hect0x7/JMComic-Crawler-Python)
- [JUKOMU/JMComic-Api-Java](https://github.com/JUKOMU/JMComic-Api-Java)
- [tonquer/JMComic-qt](https://github.com/tonquer/JMComic-qt)
- [youshen2/PicaV](https://github.com/youshen2/PicaV)
- [misaka10032w/Han1meViewer](https://github.com/misaka10032w/Han1meViewer)
- [Kyosee/VeneraX](https://github.com/Kyosee/VeneraX)
- [open-ani/animeko](https://github.com/open-ani/animeko)

> jmA is not an official JM or AcFan client. Content comes from third-party sites and remains the property of its rights holders.
