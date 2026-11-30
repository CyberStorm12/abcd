/**
 * Generates Android launcher icons, the notification icon and splash screens
 * into android/app/src/main/res from the app's khatam-star mark.
 *   node scripts/android-res.cjs   (needs the playwright package on NODE_PATH)
 */
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const RES = path.join(__dirname, "..", "android", "app", "src", "main", "res");
const GREEN = "#1d4f3e", PAPER = "#f3ede2";
const star = (fill, cut, scale) => `
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <g fill="${fill}"><rect x="146" y="146" width="220" height="220" rx="10"/><rect x="146" y="146" width="220" height="220" rx="10" transform="rotate(45 256 256)"/></g>
    <g fill="none" stroke="${cut}" stroke-width="12" stroke-linejoin="round"><rect x="196" y="196" width="120" height="120"/><rect x="196" y="196" width="120" height="120" transform="rotate(45 256 256)"/></g>
    <circle cx="256" cy="256" r="22" fill="${cut}"/>
  </g>`;
// cut-outs on a monochrome icon must be transparent: draw them with a mask
const statIcon = `
  <defs><mask id="m"><rect width="512" height="512" fill="white"/>${star("transparent", "black", 1.3).replace('fill="transparent"', 'fill="none"')}</mask></defs>
  <g mask="url(#m)">${star("#fff", "#fff", 1.3)}</g>`;

const DENS = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const jobs = [];
for (const [d, f] of Object.entries(DENS)) {
  const L = Math.round(48 * f), F = Math.round(108 * f), N = Math.round(24 * f);
  jobs.push([`mipmap-${d}/ic_launcher.png`, L, L, `<rect width="512" height="512" rx="96" fill="${GREEN}"/>${star(PAPER, GREEN, 0.95)}`]);
  jobs.push([`mipmap-${d}/ic_launcher_round.png`, L, L, `<circle cx="256" cy="256" r="256" fill="${GREEN}"/>${star(PAPER, GREEN, 0.85)}`]);
  jobs.push([`mipmap-${d}/ic_launcher_foreground.png`, F, F, star(PAPER, GREEN, 0.62)]);
  jobs.push([`drawable-${d}/ic_stat_tazkirah.png`, N, N, statIcon]);
}
for (const dir of fs.readdirSync(RES).filter((x) => x.startsWith("drawable"))) {
  const file = path.join(RES, dir, "splash.png");
  if (!fs.existsSync(file)) continue;
  const buf = fs.readFileSync(file);
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20); // PNG IHDR
  jobs.push([`${dir}/splash.png`, w, h, null]);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [rel, w, h, body] of jobs) {
    await page.setViewportSize({ width: w, height: h });
    const s = Math.min(w, h) * 0.26;
    const html = body
      ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${w}" height="${h}">${body}</svg>`
      : `<div style="width:${w}px;height:${h}px;background:${PAPER};display:grid;place-items:center"><svg viewBox="0 0 512 512" width="${s}" height="${s}">${star(GREEN, PAPER, 1.35)}</svg></div>`;
    await page.setContent(`<html><body style="margin:0;background:transparent">${html}</body></html>`);
    fs.mkdirSync(path.join(RES, path.dirname(rel)), { recursive: true });
    await page.screenshot({ path: path.join(RES, rel), omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
  }
  await browser.close();
  console.log(`wrote ${jobs.length} images`);
})();
