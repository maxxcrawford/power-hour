## License

This project is source-available under the Elastic License 2.0 (ELv2).

You are permitted to:

* View and inspect the source code.
* Modify the software.
* Self-host the software for personal use.

You may not offer the software as a hosted or managed service to third parties in violation of the license.

For alternative commercial licensing arrangements, please contact the author.

Copyright © 2026 Maxx Crawford. All rights reserved subject to the permissions granted under ELv2.

## Development

Use Node.js 20.19 or later in the 20.x line, or Node.js 22.12 or later.

```sh
npm ci
npm run dev
npm run build
npm run preview
```

The dev and preview servers serve `/` and `/player.html`. `npm run dev` watches source files and updates the browser as you edit. Run `npm run build` to regenerate `dist/` for static hosting.

No API keys or environment variables are required. YouTube playback uses the public IFrame Player API. Copy `.env.example` to `.env` if you need local configuration later. Git ignores `.env` and its mode-specific variants. Keep secrets in local tooling or server-side configuration because Vite exposes `VITE_` variables to browser code. [Vite environment variables](https://vite.dev/guide/env-and-mode)

See the [PR plan](PR-PLAN.md) for the next changes and their merge checks.
