<div align="center">
  <h1>Spicetify Apps</h1>

  <p><strong>New pages for the Spotify desktop app. Move your library anywhere, or see it as a map.</strong></p>

  <p>
    <a href="https://github.com/Prog-Jacob/spicetify-apps/releases"><img src="https://img.shields.io/github/downloads/Prog-Jacob/spicetify-apps/total?style=for-the-badge&colorA=1e1e2e&colorB=89b4fa&label=downloads" alt="Total downloads" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/Prog-Jacob/spicetify-apps?style=for-the-badge&colorA=1e1e2e&colorB=cba6f7" alt="MIT License" /></a>
  </p>

<a href="#apps">Apps</a>
<span>&nbsp;&middot;&nbsp;</span>
<a href="#install">Install</a>
<span>&nbsp;&middot;&nbsp;</span>
<a href="#build-your-own">Build your own</a>
<span>&nbsp;&middot;&nbsp;</span>
<a href="#contributors">Contributors</a>

</div>

## Apps

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="apps/data-porter"><img src="apps/data-porter/preview/preview.webp" width="100%" alt="Data Porter" /></a>
      <h3><a href="apps/data-porter">Data Porter</a></h3>
      Back up your library to one JSON file. Restore it, or move it to another account.
      <br /><br />
      <sub>Playlists · Liked Songs · Albums · Artists · Podcasts</sub>
    </td>
    <td width="50%" valign="top">
      <a href="apps/constellation"><img src="apps/constellation/preview/preview.webp" width="100%" alt="Constellation" /></a>
      <h3><a href="apps/constellation">Constellation</a></h3>
      See your library as a live map. Find the music you share with friends.
      <br /><br />
      <sub>Artists · Albums · Playlists · Tracks · Friends</sub>
    </td>
  </tr>
</table>

Both apps run inside Spotify, in English and Arabic. They need no extra login or API key.

## Install

1. Install [Spicetify](https://spicetify.app/docs/advanced-usage/installation).
2. Run the line for the app you want.

   **macOS / Linux**

   ```sh
   # Data Porter
   curl -fsSL https://raw.githubusercontent.com/Prog-Jacob/spicetify-apps/main/install.sh | bash -s data-porter

   # Constellation
   curl -fsSL https://raw.githubusercontent.com/Prog-Jacob/spicetify-apps/main/install.sh | bash -s constellation
   ```

   **Windows (PowerShell)**

   ```powershell
   # Data Porter
   iex "& { $(iwr -useb https://raw.githubusercontent.com/Prog-Jacob/spicetify-apps/main/install.ps1) } data-porter"

   # Constellation
   iex "& { $(iwr -useb https://raw.githubusercontent.com/Prog-Jacob/spicetify-apps/main/install.ps1) } constellation"
   ```

3. Click the app's icon in Spotify's top bar, next to Home.

**Update:** run the same line again. Each app shows a banner when a new version is out.

**Manual install or uninstall:** see the page for [Data Porter](apps/data-porter#install) or [Constellation](apps/constellation#install).

**Something broken?** Update Spotify, Spicetify and the app first. If that does not help, [open an issue](https://github.com/Prog-Jacob/spicetify-apps/issues) with their versions and your operating system.

## Build your own

This repo is also a kit for your own Spicetify apps. It gives you Spotify API wrappers, hooks, translations and themed UI, so a new app works on its first run.

You need Node.js 22+, pnpm 11+ and Spicetify. Click **Use this template** at the top of this page, clone your new repo, then run:

```sh
pnpm install
pnpm setup-fork     # makes it yours
pnpm create-app     # makes a new app in apps/
pnpm dev            # opens Spotify with every app loaded, rebuilds on save
```

| I want to             | Run                  |
| --------------------- | -------------------- |
| Check before I commit | `pnpm precommit`     |
| Ship a release        | `pnpm release <app>` |

The [developer guide](CONTRIBUTING.md) explains the layout, the shared building blocks and the release flow. Pull requests are welcome.

## Contributors

**[AlexanderDotH](https://github.com/AlexanderDotH)** built Constellation's playlist bubbles, profile markers and shared music paths. They also moved the map to WebGL, which keeps large libraries smooth.

Thanks to [digibigbyte](https://github.com/digibigbyte) for the ideas behind Data Porter's taste exclusions and content preview. Thanks to [helxozm-ctrl](https://github.com/helxozm-ctrl), [n0uret](https://github.com/n0uret) and [YourMajestyTheEye](https://github.com/YourMajestyTheEye) for bug reports that led to fixes.

---

<p align="center"><sub>MIT License &copy; 2026 Ahmed Abdelaziz. Spicetify's <a href="packages/shared/src/types/spicetify">typings</a> are LGPL-2.1.</sub></p>
