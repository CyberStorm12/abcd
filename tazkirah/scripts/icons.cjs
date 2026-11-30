/**
 * Renders the app icons (PNG) from SVG with Playwright.
 *   node scripts/icons.cjs   (requires the playwright package available on NODE_PATH)
 */
const { chromium } = require("playwright");
const path = require("path");

// eight-pointed star = union of two squares; inner star outline + dot
const star = (fill, inner, scale = 1) => `
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <g fill="${fill}">
      <rect x="146" y="146" width="220" height="220" rx="10"/>
      <rect x="146" y="146" width="220" height="220" rx="10" transform="rotate(45 256 256)"/>
    </g>
    <g fill="none" stroke="${inner}" stroke-width="10" stroke-linejoin="round">
      <rect x="196" y="196" width="120" height="120"/>
      <rect x="196" y="196" width="120" height="120" transform="rotate(45 256 256)"/>
    </g>
    <circle cx="256" cy="256" r="22" fill="${inner}"/>
  </g>`;
const GREEN = "#1d4f3e", PAPER = "#f3ede2";
const icons = {
  "icon-512.png": [512, `<rect width="512" height="512" rx="112" fill="${GREEN}"/>${star(PAPER, GREEN, 1)}`],
  "icon-192.png": [192, `<rect width="512" height="512" rx="112" fill="${GREEN}"/>${star(PAPER, GREEN, 1)}`],
  "apple-touch-icon.png": [180, `<rect width="512" height="512" fill="${GREEN}"/>${star(PAPER, GREEN, 0.92)}`],
  "maskable-512.png": [512, `<rect width="512" height="512" fill="${GREEN}"/>${star(PAPER, GREEN, 0.72)}`],
  "badge-96.png": [96, `${star("#ffffff", "transparent", 1.25)}`],
  "favicon-32.png": [32, `<rect width="512" height="512" rx="96" fill="${GREEN}"/>${star(PAPER, GREEN, 1.1)}`],
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [name, [size, body]] of Object.entries(icons)) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}">${body}</svg></body></html>`);
    await page.screenshot({ path: path.join(__dirname, "..", "public", "icons", name), omitBackground: true });
    console.log("✓", name);
  }
  await browser.close();
})();
