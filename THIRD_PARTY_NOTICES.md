# Third-Party Notices

This project references or adapts the following third-party icon design conventions and optional integrations.

---

## Lucide Icons

- License: ISC License
- Source: <https://github.com/lucide-icons/lucide>
- Used in: `mods/sftp/icons/*.svg` (22 minimal 24×24 stroke SVG icons following Lucide path conventions)
- Original license text:

```text
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## Optional Runtime Integration: Better Icons (`munza/herdr-mods`)

- Source: <https://github.com/munza/herdr-mods/tree/main/better-icons>
- Not bundled in this repository. When installed separately at `~/.config/herdr-app/mods/better-icons/`, `mods/sftp/ui.js` reads its `icons.json` at runtime to display file-type icons and falls back to built-in SVGs when absent.
