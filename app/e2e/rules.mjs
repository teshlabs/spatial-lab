// The design rules a screenshot can be held to: text of 14 px or more, controls of 40 px or more,
// words that stand out from what is behind them, and nothing cut short. Returns a line for each
// breach on what is in view.

export const measure = (page) =>
  page.evaluate(() => {
    const found = [];
    const dialog = [...document.querySelectorAll('dialog[open]')].at(-1);
    const scope = dialog ?? document.body;
    const rgb = (text) => {
      const [r, g, b, a = 1] = (text.match(/[\d.]+/g) ?? []).map(Number);
      // color-mix() answers as color(srgb ...), in parts of one.
      return text.startsWith('color(srgb') ? [r * 255, g * 255, b * 255, a] : [r, g, b, a];
    };
    const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3]));
    // The colour behind an element: the fills of it and what holds it, a gradient by its middle stop.
    const behind = (el) => {
      const layers = [];
      for (let e = el; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        const stops = s.backgroundImage.startsWith('linear-gradient') ? s.backgroundImage.match(/rgba?\([^)]*\)|color\(srgb[^)]*\)/g) : null;
        // A gradient that is clear at its middle only shades the fill under it.
        const middle = stops ? rgb(stops[Math.floor(stops.length / 2)]) : null;
        const fill = middle && middle[3] > 0 ? middle : rgb(s.backgroundColor);
        if (fill[3] > 0) layers.push(fill);
        if (fill[3] === 1) break;
      }
      return layers.reverse().reduce((under, top) => over(top, under), [20, 17, 14]);
    };
    const light = (c) => {
      const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
    const shown = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) return false;
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
      // Hidden by being scrolled out of a box that clips, or under something else.
      const x = Math.min(innerWidth - 1, Math.max(0, r.x + r.width / 2));
      const y = Math.min(innerHeight - 1, Math.max(0, r.y + r.height / 2));
      const hit = document.elementFromPoint(x, y);
      return !!hit && (el === hit || el.contains(hit) || hit.contains(el));
    };
    const name = (el) =>
      `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className.split(' ').filter((c) => !c.startsWith('svelte-')).join('.')}` : ''} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}"`;

    for (const el of scope.querySelectorAll('*')) {
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (own && shown(el) && !el.closest('option, .unseen, [aria-hidden="true"]')) {
        const s = getComputedStyle(el);
        const svg = el instanceof SVGElement;
        const scale = svg ? (el.ownerSVGElement?.getScreenCTM()?.a ?? 1) : 1;
        const size = parseFloat(s.fontSize) * scale;
        if (size < 13.9) found.push(`small text ${size.toFixed(1)} px: ${name(el)}`);
        if (!el.closest(':disabled')) {
          const under = behind(svg ? el.ownerSVGElement : el);
          const ratio = contrast(over(rgb(svg ? s.fill : s.color), under), under);
          // Large text may be fainter (WCAG 1.4.3).
          const least = size >= 24 || (size >= 18.6 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
          if (ratio < least) found.push(`faint text ${ratio.toFixed(1)}: ${name(el)}`);
        }
        if (!svg && el.scrollWidth > el.clientWidth + 1 && s.overflowX !== 'visible' && s.overflowX !== 'auto' && s.overflowX !== 'scroll') {
          found.push(`cut text: ${name(el)}`);
        }
      }
      if (el.matches('button, select, input:not([type="hidden"]), a[href], [role="slider"], [role="button"]') && shown(el)) {
        // A box with a label around it is touched by the label.
        const target = el.matches('input') ? (el.closest('label') ?? el) : el;
        const box = target.getBoundingClientRect();
        // A small control may take a larger touch with a pseudo-element laid around it.
        const after = getComputedStyle(target, '::after');
        const reach = (v) => (after.content !== 'none' && after.position === 'absolute' ? Math.max(0, -parseFloat(v) || 0) : 0);
        const scale = box.width / (target.offsetWidth || box.width);
        const r = { width: box.width + (reach(after.left) + reach(after.right)) * scale, height: box.height + (reach(after.top) + reach(after.bottom)) * scale };
        if (Math.min(r.width, r.height) < 39.5) found.push(`small control ${Math.round(r.width)}x${Math.round(r.height)}: ${name(el)}`);
      }
    }
    return found;
  });
