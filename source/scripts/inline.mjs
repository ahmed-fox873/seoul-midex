// One self-contained index.html for the GitHub web uploader.
// The bundle goes in as base64 and is imported from a blob URL: base64 contains no "<" or
// "</script", so the HTML parser cannot terminate the script early (that failure dumped the
// whole bundle into the page as text on the live site on 23 Dec).
import fs from 'node:fs'
import { execSync } from 'node:child_process'
const dist = 'dist'
let html = fs.readFileSync(`${dist}/index.html`, 'utf8')
const hash = execSync('git rev-parse --short HEAD').toString().trim()
const js = html.match(/<script[^>]+src="\.\/([^"]+\.js)"[^>]*><\/script>/)
const css = html.match(/<link[^>]+href="\.\/([^"]+\.css)"[^>]*>/)
if (!js || !css) throw new Error('expected one bundled js and css in dist/index.html')
const b64 = fs.readFileSync(`${dist}/${js[1]}`).toString('base64')
const cssSrc = fs.readFileSync(`${dist}/${css[1]}`, 'utf8').replace(/<\/style/gi, '<\\/style')
const loader = `<script>
(function(){var r=atob("${b64}");var u=new Uint8Array(r.length);for(var i=0;i<r.length;i++)u[i]=r.charCodeAt(i);var b=new Blob([u],{type:"text/javascript;charset=utf-8"});import(URL.createObjectURL(b));})();
</script>`
html = html.replace(js[0], loader)
html = html.replace(css[0], `<style>\n${cssSrc}\n</style>`)
html = html.replace('<head>', `<head>\n    <!-- build ${hash} · inlined ${new Date().toISOString().slice(0, 19)}Z -->`)
fs.mkdirSync('dist-inline', { recursive: true })
fs.writeFileSync('dist-inline/index.html', html)
console.log(`dist-inline/index.html ${(html.length / 1024).toFixed(0)} kB · build ${hash}`)
