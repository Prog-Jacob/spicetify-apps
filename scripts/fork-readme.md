<div align="center">
  <h1>{{NAME}}</h1>

  <p><strong>Custom pages for the Spotify desktop app, built on <a href="https://spicetify.app">Spicetify</a>.</strong></p>
</div>

## Apps

{{APPS}}

## Build your own

You need Node.js 22+, pnpm 11+ and [Spicetify](https://spicetify.app/docs/advanced-usage/installation).

```sh
pnpm install
pnpm create-app     # makes a new app in apps/
pnpm dev            # opens Spotify with every app loaded, rebuilds on save
```

The [developer guide](CONTRIBUTING.md) explains the layout, the shared building blocks and the release flow.

## Credits

Built from [Prog-Jacob/spicetify-apps](https://github.com/Prog-Jacob/spicetify-apps), under the MIT License. Spicetify's [typings](packages/shared/src/types/spicetify) are LGPL-2.1.
