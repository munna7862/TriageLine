/** Script for `page.evaluate`: every text with less than 4.5:1 against the colour behind it. */
export const LOW_CONTRAST = `(() => {
  const parts = (color) => color.match(/[\\d.]+/g).map(Number);
  const light = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const background = (node) => { for (; node; node = node.parentElement) { const color = parts(getComputedStyle(node).backgroundColor); if (color.length === 3 || color[3] === 1) return color; } };
  const found = [];
  for (const node of document.querySelectorAll('main *, footer')) {
    if (![...node.childNodes].some((child) => child.nodeType === 3 && child.data.trim())) continue;
    const [a, b] = [light(parts(getComputedStyle(node).color)), light(background(node))].sort((x, y) => y - x);
    const contrast = (a + 0.05) / (b + 0.05);
    if (contrast < 4.5) found.push(node.className + ' ' + node.tagName + ' ' + contrast.toFixed(2));
  }
  return found;
})()`;
