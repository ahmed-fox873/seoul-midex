# The inlined bundle, and why the loader looks the way it does

This note exists so nobody "tidies up" the loader and breaks the live page in the same way twice.

## What ships
The published page is one `index.html`. `scripts/inline.mjs` takes `dist/index.html`, finds the
built JS and CSS, and writes them into the document: the CSS as a `<style>` block and the JS as a
base64 string inside a small loader. It also writes a build marker as the first thing inside
`<head>` (`<!-- build <short-hash> · inlined <UTC time> -->`), which is what every publish
verification reads.

## What broke, and why the loader is not over-engineering
The first publish inlined the bundle as a plain `<script>…bundle…</script>`. The page served, and
rendered blank: `#root` had no children and `document.body.innerText` was 165,446 characters of
JavaScript source. The bundle contains the sequence `</script` (inside strings), and the HTML
parser ends an inline script at the first `</script` it sees regardless of JavaScript syntax. The
rest of the bundle was then parsed as document text.

Base64 cannot contain `<`, so the parser cannot terminate the tag early. That is the entire reason
for the encoding.

The first base64 attempt then produced mojibake in every Arabic string, because it did
`new Blob([atob(b64)])`: `atob` returns a binary *string*, and handing a string to `Blob` encodes
it as UTF-8, which corrupts every byte above 0x7F. The loader therefore decodes to a `Uint8Array`
byte by byte before constructing the Blob.

## What the loader does
    atob(b64) -> Uint8Array (one byte per char code) -> new Blob([bytes], {type:"text/javascript;charset=utf-8"})
    -> import(URL.createObjectURL(blob))

- The bytes come from the document itself. Nothing is fetched; there is no remote origin in this path.
- The blob URL is same-origin and ephemeral; the browser discards it with the document.
- The decoded content **is** executed as code, because it is the application. It is our own build
  output, produced by `vite build` from this repository, and it is the same code that would have
  been served as `assets/index-*.js` in a normal multi-file deploy.
- The CSS is inlined as text with any `</style` escaped.

## Consequences to keep in mind
- The published file is large (about 515 kB before fonts). That is the price of a single-file
  upload route; the basins and the snapshot are served as separate JSON files instead.
- Fonts are **not** inlined: `src/fonts.css` references `fonts/*.woff2` relative to the page, so a
  publish must upload the `fonts/` directory alongside `index.html`, or the page silently falls
  back to system fonts.
- Verification after a publish is marker + size + sha256 + `atob(` once, from a URL carrying
  `?v=<build>`, because Pages caches the document for ten minutes and Arabic strings cannot be
  grepped out of a base64 bundle.
