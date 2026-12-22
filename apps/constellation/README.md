<div align="center">
  <a href="https://github.com/Prog-Jacob/spicetify-apps/releases?q=constellation">
    <img src="preview/preview.webp" width="100%" alt="Constellation demo" />
  </a>

  <br />

  <h1>Constellation</h1>

  <p><strong>A graph view of your Spotify universe: songs, artists, albums, playlists, and people, drawn from the relationships already in your library.</strong></p>

  <p>
    <a href="https://github.com/Prog-Jacob/spicetify-apps/releases?q=constellation"><img src="https://img.shields.io/github/package-json/v/Prog-Jacob/spicetify-apps?filename=apps/constellation/package.json&style=for-the-badge&colorA=1e1e2e&colorB=a6e3a1&label=version" alt="Version" /></a>
    <a href="https://github.com/Prog-Jacob/spicetify-apps/releases?q=constellation"><img src="https://img.shields.io/github/downloads/Prog-Jacob/spicetify-apps/spicetify-constellation.release.zip?style=for-the-badge&colorA=1e1e2e&colorB=89b4fa&label=downloads" alt="Downloads" /></a>
  </p>

<a href="#install">Install</a>
<span>&nbsp;&middot;&nbsp;</span>
<a href="#explore">Explore</a>
<span>&nbsp;&middot;&nbsp;</span>
<a href="#controls">Controls</a>
<span>&nbsp;&middot;&nbsp;</span>
<a href="https://github.com/Prog-Jacob/spicetify-apps/issues">Report a Bug</a>

<br /><br />

</div>

**Which artist links your two favorite playlists? How does a friend's playlist lead to an album you love?** Constellation draws your library as a graph, like Obsidian does for notes, and lets you see the answer.

- **Items** are your tracks, artists, albums, playlists, and the people you follow. Each one shows its real artwork.
- **Links** are facts Spotify already stores: who plays a track, which album holds it, who made a playlist, what you saved.

## Explore

| To                      | Do this                                            |
| ----------------------- | -------------------------------------------------- |
| Inspect an item         | Click it                                           |
| Pull in its links       | Double-click it                                    |
| Pin it in place         | Drag it                                            |
| Highlight its neighbors | Hover over it                                      |
| Open it in Spotify      | Right-click it                                     |
| Select it for a path    | Shift-click it                                     |
| Zoom / pan              | Scroll or use +/&minus; / drag the background      |
| Pan sideways            | Hold Shift and scroll                              |
| Pan up and down         | Hold Command (Alt on Windows and Linux) and scroll |
| Jump to an item         | Type its name in search, then press Enter          |

The inspector shows an item's links by type. From there you can play, queue, open, expand, or show only its connections.

**Liked Songs** is a playlist like any other. Double-click it to bring in your saved tracks.

<img src="preview/graph.webp" width="100%" alt="An artist with only its connections shown" />

## Paths between items

Shift-click two or more items, then turn on **Paths between**. Only the items on a route from one pick to another stay.

The result is exact. An item stays only if a route passes through it without going back. A playlist that hangs off one pick does not count as a link. The **Detour** slider allows routes that are longer than the shortest one, in extra hops.

## Profiles and shared music

The people you follow and the people who follow you come in with their public playlists. **View &rarr; Profile markers** shows or hides the markers of **Mutual**, **Following** and **Followers**. Chips at the edge of the graph point to you and up to five of the nearest profiles off screen. Click a chip to go there.

Click a profile to see the music you share. One route lights up for each kind of music you share: playlist, track, album and artist. **Shared tracks by playlist** pairs your playlists with theirs. Hover a pair to show its route. Shift-click two profiles to compare them. Select a track to see related tracks from the same album, artist or playlist.

Select your own profile to see **Strongest connections**: the people who share the most music with you.

**Load follow connections** shows which people you follow also follow each other. It reads one profile at a time. If Spotify stops the requests, the connections that loaded stay.

![Profile markers and playlists in a sample library](preview/profile-map.webp)

![Shared music paths between two sample profiles](preview/shared-music-paths.webp)

## Controls

Open **Controls** for three tabs.

<details open>
<summary><strong>View: change what you see</strong></summary>

<br />

| Control                 | Effect                                                         |
| ----------------------- | -------------------------------------------------------------- |
| **Show**                | Turn each type on or off: User, Artist, Album, Playlist, Track |
| **Size by connections** | Make well-linked items larger                                  |
| **Color by cluster**    | Color each group of closely linked items                       |
| **Collaborations**      | Show links between artists who work together                   |
| **Hide dead ends**      | Hide items with fewer than two visible links                   |
| **Added since**         | Hide items you saved before a date                             |
| **Expand visible**      | Pull in links for every visible item. You can cancel.          |
| **Refresh library**     | Read your library again without a Spotify restart              |
| **Release pins**        | Free every pinned item                                         |

</details>

<details>
<summary><strong>Physics: tune the layout</strong></summary>

<br />

Sliders for **Repulsion**, **Link length**, **Gravity** and **Spacing** change the layout live. **Freeze** stops all movement. **Reset** sets the defaults again.

Playlists group their tracks into bubbles. When a track appears in several playlists, it sits in the smallest one and keeps links to the others. Drag a bubble to move it as one. **Spacing** adjusts the gaps within and between bubbles.

</details>

<details>
<summary><strong>Items: grow or trim the graph</strong></summary>

<br />

- **Add** a profile, artist, album, or playlist. Paste its Spotify link or URI.
- **Remove** an item. Items you can reach only through it go too. To keep a type, clear it under **Also remove connected**.
- **Undo** a removal at once, or **Restore** the full branch later, with its links. Your own item always stays.

</details>

## Export

**Export &rarr; Image** saves the view as `constellation.png`. **Export &rarr; Data** saves the graph as `constellation.json`. Both go to your Downloads folder.

## More

- **Large libraries.** The graph uses WebGL when available. It hides overlapping labels as the graph gets denser. **Expand visible** stops at about 100,000 items and keeps what loaded. After that, double-click an item to expand it.
- **Fast return.** Your last graph opens at once. After 6 hours, the app reads your library again in the background and keeps your expansions.
- **Your setup stays.** Pins, physics and view settings are kept between sessions.
- **English and Arabic.** The app follows Spotify's language setting.
- **Update banner** when a new version is out.

## Install

You need [Spicetify](https://spicetify.app/docs/advanced-usage/installation). Run the line again to update.

**macOS / Linux**

```sh
curl -fsSL https://raw.githubusercontent.com/Prog-Jacob/spicetify-apps/main/install.sh | bash -s constellation
```

**Windows (PowerShell)**

```ps1
iex "& { $(iwr -useb https://raw.githubusercontent.com/Prog-Jacob/spicetify-apps/main/install.ps1) } constellation"
```

<details>
<summary><strong>Manual installation</strong></summary>

<br />

1. Download the zip from the [latest release](https://github.com/Prog-Jacob/spicetify-apps/releases?q=constellation&expanded=true).
2. Put the `constellation` folder in your Spicetify `CustomApps` folder:

   ```
   spicetify/CustomApps/
     constellation/
       index.js
       manifest.json
       style.css
   ```

3. Turn it on:

   ```sh
   spicetify config custom_apps constellation
   spicetify apply
   ```

</details>

<details>
<summary><strong>Uninstall</strong></summary>

<br />

```sh
spicetify config custom_apps constellation-
spicetify apply
```

Then delete the `constellation` folder from `CustomApps`.

</details>

---

<p align="center">
  <a href="https://github.com/Prog-Jacob/spicetify-apps/issues">Report an Issue</a>
  <span>&nbsp;&middot;&nbsp;</span>
  <a href="CHANGELOG.md">Changelog</a>
  <span>&nbsp;&middot;&nbsp;</span>
  <a href="https://github.com/Prog-Jacob/spicetify-apps/releases?q=constellation&expanded=true">Latest Release</a>
</p>
