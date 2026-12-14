// Red and green 0/1 roses bloom in <pre data-heart>, then dissolve into a rotating, beating blue heart.
// Shape: the classic heart curve x = 16 sin³t, y = 13 cos t − 5 cos 2t − 2 cos 3t − cos 4t (deep notch,
// sharp tip), puffed into a pillow whose thickness follows the distance to the outline. Sampled once into
// a point cloud with normals; each frame turns it around the vertical axis, projects it with a z-buffer
// and shades it in four opacity steps.
(() => {
    const pre = document.querySelector("[data-heart]");
    if (!pre) return;

    const COLS = 50,
        ROWS = 28;
    const SX = 21.5, // screen cells per model unit: chars are ~0.62 as wide as tall
        SY = 13.2;

    // Outline polygon, normalised to roughly −1..1 on both axes.
    const poly = [];
    for (let i = 0; i < 360; i++) {
        const t = (2 * Math.PI * i) / 360;
        poly.push([
            (16 * Math.sin(t) ** 3) / 16,
            (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 2.5) /
                16,
        ]);
    }
    const inside = (x, y) => {
        let c = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const [xi, yi] = poly[i],
                [xj, yj] = poly[j];
            if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
        }
        return c;
    };
    const edgeDist = (x, y) => {
        let m = Infinity;
        for (const [px, py] of poly) m = Math.min(m, (px - x) ** 2 + (py - y) ** 2);
        return Math.sqrt(m);
    };

    // Height map on a grid: pillow profile h = sqrt(1 − (1 − d/dmax)²), so the rim is rounded.
    const N = 120,
        LO = -1.1,
        STEP = 2.2 / N,
        T = 0.32; // half-thickness at the thickest point
    const d = new Float32Array(N * N).fill(-1);
    let dmax = 0;
    for (let gy = 0; gy < N; gy++)
        for (let gx = 0; gx < N; gx++) {
            const x = LO + (gx + 0.5) * STEP,
                y = LO + (gy + 0.5) * STEP;
            if (inside(x, y)) dmax = Math.max(dmax, (d[gy * N + gx] = edgeDist(x, y)));
        }
    const h = (gx, gy) => {
        const v = d[Math.min(N - 1, Math.max(0, gy)) * N + Math.min(N - 1, Math.max(0, gx))];
        return v < 0 ? 0 : T * Math.sqrt(1 - (1 - v / dmax) ** 2);
    };

    const pts = []; // [x, y, z, nx, ny, nz] per point
    const push = (x, y, z, nx, ny, nz) => {
        const l = Math.hypot(nx, ny, nz) || 1;
        pts.push(x, y, z, nx / l, ny / l, nz / l);
    };
    for (let gy = 0; gy < N; gy++)
        for (let gx = 0; gx < N; gx++) {
            if (d[gy * N + gx] < 0) continue;
            const x = LO + (gx + 0.5) * STEP,
                y = LO + (gy + 0.5) * STEP,
                z = h(gx, gy);
            const hx = (h(gx + 1, gy) - h(gx - 1, gy)) / (2 * STEP),
                hy = (h(gx, gy + 1) - h(gx, gy - 1)) / (2 * STEP);
            push(x, y, z, -hx, -hy, 1); // front sheet
            push(x, y, -z, -hx, -hy, -1); // back sheet
            if (d[gy * N + gx] < 2.5 * STEP) {
                // rim wall, so the heart stays solid when seen edge-on
                for (let k = -2; k <= 2; k++) push(x, y, (z * k) / 3, -hx, -hy, 0);
            }
        }

    const hash = (x) => {
        // small integer mixer, so neighbouring points get unrelated bits
        x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
        x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
        return (x ^ (x >>> 16)) >>> 0;
    };

    const light = [-0.45, 0.45, 0.77].map((v, _, a) => v / Math.hypot(...a)); // from upper left, in front

    // A layer is one picture in the cell grid: shade -1 empty, 0 (dark) .. 3 (lit); hue 0 accent,
    // 1 petal red, 2 leaf green; bit is the 0/1 drawn in the cell.
    const layer = () => ({
        shade: new Int8Array(COLS * ROWS).fill(-1),
        hue: new Uint8Array(COLS * ROWS),
        bit: new Uint8Array(COLS * ROWS),
    });

    function heart(t, tick, L) {
        // A full turn that slows down facing front and back and hurries through the edge-on views.
        const th = t / 1500;
        const ang = th - 0.4 * Math.sin(2 * th);
        const beat = 1 + 0.07 * Math.pow(Math.max(0, Math.sin(t / 260)), 6); // short pulse
        const c = Math.cos(ang),
            s = Math.sin(ang);
        const zbuf = new Float32Array(COLS * ROWS).fill(-Infinity);
        for (let i = 0; i < pts.length; i += 6) {
            const x = pts[i],
                y = pts[i + 1],
                z = pts[i + 2];
            const rx = x * c + z * s,
                rz = -x * s + z * c; // turn around the vertical axis; the viewer is at +z
            const sx = Math.round(COLS / 2 + rx * beat * SX);
            const sy = Math.round(ROWS / 2 - 0.5 - y * beat * SY);
            if (sx < 0 || sx >= COLS || sy < 0 || sy >= ROWS) continue;
            const k = sy * COLS + sx;
            if (rz <= zbuf[k]) continue;
            zbuf[k] = rz;
            const nx = pts[i + 3] * c + pts[i + 5] * s,
                nz = -pts[i + 3] * s + pts[i + 5] * c;
            const lum = nx * light[0] + pts[i + 4] * light[1] + nz * light[2];
            L.shade[k] = lum > 0.55 ? 3 : lum > 0.2 ? 2 : lum > -0.15 ? 1 : 0;
            L.bit[k] = hash((i / 6) * 31 + tick) & 1; // bits ride on the surface and flip slowly
        }
    }

    // Three roses whose stems meet at the bottom: head x, head y, head radius, stem bend, leaf side, delay ms.
    const ROSES = [
        [-0.62, 0.3, 0.3, -0.45, -1, 300],
        [0.62, 0.36, 0.3, 0.45, 1, 550],
        [0, 0.6, 0.36, -0.05, 1, 0],
    ];
    const clamp = (v) => Math.min(1, Math.max(0, v));
    const ease = (v) => 1 - (1 - v) ** 3;

    function roses(t, tick, L) {
        const put = (x, y, shade, hue) => {
            const sx = Math.round(COLS / 2 + x * SX),
                sy = Math.round(ROWS / 2 - 0.5 - y * SY);
            if (sx < 0 || sx >= COLS || sy < 0 || sy >= ROWS) return;
            const k = sy * COLS + sx;
            L.shade[k] = shade;
            L.hue[k] = hue;
            L.bit[k] = hash(k * 7919 + tick) & 1;
        };
        for (const [hx, hy, R, bend, side, delay] of ROSES) {
            // Stem: a quadratic curve from the shared base up to the head, drawn as far as it has grown.
            const grow = ease(clamp((t - delay) / 1400));
            const at = (u) => [
                2 * u * (1 - u) * bend + u * u * hx,
                -1 * (1 - u) ** 2 + 2 * u * (1 - u) * -0.35 + u * u * hy,
            ];
            for (let u = 0; u <= grow; u += 0.01) put(...at(u), 1, 2);

            // Leaf: an almond off the stem, midrib dark, the upper half lit.
            const leaf = ease(clamp((t - delay - 900) / 900));
            if (leaf > 0) {
                const [lx, ly] = at(0.42);
                const dx = side * Math.cos(0.55),
                    dy = Math.sin(0.55);
                for (let a = 0; a <= 1; a += 0.03)
                    for (let w = -1; w <= 1; w += 0.12) {
                        const along = a * 0.3 * leaf,
                            across = w * 0.07 * leaf * Math.sin(Math.PI * a);
                        put(
                            lx + dx * along - dy * across,
                            ly + dy * along + dx * across,
                            Math.abs(w) < 0.2 ? 1 : w * side > 0 ? 3 : 2,
                            2,
                        );
                    }
            }

            // Head: once the stem is up, a bud opens into a scalloped disc with a spiral of petals.
            const b = clamp((t - delay - 1300) / 2600);
            if (grow < 1) continue;
            const open = ease(b),
                r0 = R * (0.2 + 0.8 * open);
            for (let row = 0; row < ROWS; row++)
                for (let col = 0; col < COLS; col++) {
                    const dx = (col - COLS / 2) / SX - hx,
                        dy = ((ROWS / 2 - 0.5 - row) / SY - hy) / 0.9;
                    const r = Math.hypot(dx, dy),
                        phi = Math.atan2(dy, dx);
                    if (r > r0 * (0.86 + 0.14 * Math.abs(Math.sin(2.5 * phi)))) continue;
                    // The spiral turns as the rose opens, so the petals seem to unfurl.
                    const v = (r / r0) * 1.8 + phi / (2 * Math.PI) + (1 - open) * 1.2;
                    const f = v - Math.floor(v);
                    const shade = r < 0.18 * r0 ? 1 : f < 0.2 ? 0 : f < 0.5 ? 1 : f < 0.8 ? 2 : 3;
                    const k = row * COLS + col;
                    L.shade[k] = shade;
                    L.hue[k] = 1;
                    L.bit[k] = hash(k * 7919 + tick) & 1;
                }
        }
    }

    // Timeline in ms of on-screen time: roses bloom, hold, then dissolve cell by cell, from the middle
    // out, into the heart, which arrives facing front and keeps turning from then on.
    const FADE = 5500,
        HEART = 7000;
    const order = new Float32Array(COLS * ROWS).map((_, k) => {
        const dx = (k % COLS) / COLS - 0.5,
            dy = Math.floor(k / COLS) / ROWS - 0.5;
        return 0.5 * (hash(k * 2654435761) / 2 ** 32) + 0.5 * Math.min(1, Math.hypot(dx, dy) * 1.6);
    });

    const HUES = ["", "r ", "g "];

    function frame(e) {
        const tick = Math.floor(e / 700);
        let L = layer();
        if (e >= HEART) heart(e - HEART, tick, L);
        else {
            roses(e, tick, L);
            const p = clamp((e - FADE) / (HEART - FADE));
            if (p > 0) {
                const H = layer();
                heart(e - HEART, tick, H);
                for (let k = 0; k < COLS * ROWS; k++)
                    if (order[k] < p) {
                        L.shade[k] = H.shade[k];
                        L.hue[k] = 0;
                        L.bit[k] = H.bit[k];
                    }
            }
        }
        // One span per run of equal colour and shade; the content is only spaces, 0, 1 and our own markup.
        let html = "";
        for (let r = 0; r < ROWS; r++) {
            let cur = -2;
            for (let col = 0; col < COLS; col++) {
                const k = r * COLS + col,
                    sh = L.shade[k],
                    id = sh < 0 ? -1 : L.hue[k] * 4 + sh;
                if (id !== cur) {
                    if (cur >= 0) html += "</span>";
                    if (id >= 0) html += `<span class="${HUES[L.hue[k]]}s${sh}">`;
                    cur = id;
                }
                html += sh < 0 ? " " : L.bit[k];
            }
            if (cur >= 0) html += "</span>";
            html += "\n";
        }
        pre.innerHTML = html;
    }

    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0,
        visible = true,
        elapsed = 0, // on-screen time only, so a heart below the fold still starts with the roses
        last = 0;
    const loop = (t) => {
        elapsed += last ? Math.min(t - last, 50) : 0;
        last = t;
        frame(elapsed);
        raf = requestAnimationFrame(loop);
    };
    const sync = () => {
        cancelAnimationFrame(raf);
        last = 0;
        if (still.matches)
            frame(HEART + 600); // just the heart, turned slightly so it reads as 3D
        else if (visible && !document.hidden) raf = requestAnimationFrame(loop);
    };
    new IntersectionObserver(([e]) => {
        visible = e.isIntersecting;
        sync();
    }).observe(pre);
    document.addEventListener("visibilitychange", sync);
    still.addEventListener("change", sync);
    sync();

    // Wide layout: the heart sits beside the intro, so size its font to be exactly as tall as the
    // intro text (or as wide as its column, whichever is smaller). Column widths don't depend on
    // the heart (fixed fr shares in CSS), so resizing it can't feed back into the text height.
    const header = pre.parentElement;
    const wide = matchMedia("(width >= 1200px)");
    const fit = () => {
        pre.style.fontSize = "";
        if (!wide.matches) return;
        const text = [...header.children].filter((el) => el !== pre && !el.hidden);
        const height =
            text.at(-1).getBoundingClientRect().bottom - text[0].getBoundingClientRect().top;
        const base = parseFloat(getComputedStyle(pre).fontSize);
        const box = pre.getBoundingClientRect(); // pre is max-content wide, so this is the art's size
        const column = header.getBoundingClientRect().right - box.left;
        pre.style.fontSize = `${Math.min(height / (box.height / base), column / (box.width / base))}px`;
    };
    new ResizeObserver(fit).observe(header);
    wide.addEventListener("change", fit);
})();
