# Third-party notices

## ECC

The idea that rivals' memories grow and fade with evidence comes from ECC's
continuous learning. No code was copied for it.

`scripts/lib/git.mjs` adapts the hermetic git environment and runner from
[ECC](https://github.com/affaan-m/ECC) (`scripts/lib/worktree-lifecycle/git.js`),
`scripts/lib/page.mjs` adapts its check that a local page is only read from the
same computer (`scripts/lib/loopback-guard.js`), and
`scripts/lib/share.mjs` adapts several patterns for finding secrets
(`scripts/hooks/pre-bash-commit-quality.js` and
`scripts/lib/mcp-inventory/canonical-mcp.js`). All are used under the MIT
License:

```
MIT License

Copyright (c) 2026 Affaan Mustafa

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Fonts

The race page includes Caprasimo, Alegreya Sans, Jura, Overpass and IM Fell
English, each under the SIL Open Font License 1.1. Their notices and the licence
text are in [`ui/fonts/LICENSES.txt`](ui/fonts/LICENSES.txt).
