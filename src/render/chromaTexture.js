import * as THREE from "three";

/**
 * Load image and remove green-screen / flat studio backdrop → transparent texture.
 */
export function loadChromaTexture(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, w, h);
        const d = imageData.data;

        const corners = [
          0,
          (w - 1) * 4,
          (h - 1) * w * 4,
          ((h - 1) * w + (w - 1)) * 4,
        ];
        let cr = 0;
        let cg = 0;
        let cb = 0;
        for (const i of corners) {
          cr += d[i];
          cg += d[i + 1];
          cb += d[i + 2];
        }
        cr /= 4;
        cg /= 4;
        cb /= 4;

        for (let i = 0; i < d.length; i += 4) {
          const r = d[i];
          const g = d[i + 1];
          const b = d[i + 2];

          const greenDominates = g > 90 && g > r * 1.25 && g > b * 1.25;
          const veryGreen = g > 150 && r < 120 && b < 120;

          const dr = r - cr;
          const dg = g - cg;
          const db = b - cb;
          const dist = Math.sqrt(dr * dr + dg * dg + db * db);
          const sat = Math.max(r, g, b) - Math.min(r, g, b);
          const nearBackdrop = dist < 42 && sat < 28;
          const brightGray = sat < 18 && r > 150 && g > 150 && b > 150 && dist < 55;

          if (greenDominates || veryGreen || nearBackdrop || brightGray) {
            d[i + 3] = 0;
          } else if (g > r + 18 && g > b + 18) {
            // 边缘去绿溢色，避免白爪子带绿边
            const spill = Math.max(r, b);
            d[i + 1] = Math.round(spill + (g - spill) * 0.25);
            d[i + 3] = Math.min(d[i + 3], 180);
          }
        }

        ctx.putImageData(imageData, 0, 0);
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        tex.userData.aspect = w / h;
        resolve(tex);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error(`failed to load ${url}`));
    img.src = url;
  });
}
