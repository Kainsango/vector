import { useState, useRef, useEffect } from "react";
import ImageTracer from "imagetracerjs";

export default function Home() {
  const [image, setImage] = useState(null);
  const [fadeRadius, setFadeRadius] = useState(120);
  const [mode, setMode] = useState("alpha"); // alpha or halftone (canvas preview only)
  // NEW: SVG mask controls
  const [maskType, setMaskType] = useState("radial"); // 'radial' | 'linear'
  const [maskCX, setMaskCX] = useState(50);   // percent
  const [maskCY, setMaskCY] = useState(50);   // percent
  const [innerPct, setInnerPct] = useState(60); // where solid starts (percent of half-diagonal)
  const [fadePct, setFadePct] = useState(30);   // width of fade band as percent
  const [linearDir, setLinearDir] = useState("bottom"); // for linear masks

  const canvasRef = useRef();

  const handleImageUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const img = new Image();
    img.src = URL.createObjectURL(file);
    img.onload = () => setImage(img);
  };

  useEffect(() => {
    if (!image) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    canvas.width = image.width;
    canvas.height = image.height;

    // draw base
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0);

    // quick preview fade (raster) so you can see it live
    if (mode === "alpha") {
      applyAlphaFadePreview(ctx, canvas.width, canvas.height, fadeRadius);
    } else {
      applyHalftoneFadePreview(ctx, canvas.width, canvas.height, fadeRadius);
    }
  }, [image, fadeRadius, mode]);

  // Canvas preview only — the real scalable fade will be in SVG mask
  const applyAlphaFadePreview = (ctx, width, height, radius) => {
    const r = Math.min(width, height) / 2;
    const cx = width / 2;
    const cy = height / 2;

    const grad = ctx.createRadialGradient(cx, cy, Math.max(0, r - radius), cx, cy, r);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = "source-over";
  };

  const applyHalftoneFadePreview = (ctx, width, height, radius) => {
    const centerX = width / 2;
    const centerY = height / 2;
    // crude preview: clears random tiny blocks near edges
    for (let y = 0; y < height; y += 4) {
      for (let x = 0; x < width; x += 4) {
        const dx = x - centerX;
        const dy = y - centerY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const edgeStart = Math.min(width, height) / 2 - radius;
        const band = radius;
        const t = (dist - edgeStart) / band;
        if (t > 0 && Math.random() < t) ctx.clearRect(x, y, 3, 3);
      }
    }
  };

  const downloadPNG = () => {
    const a = document.createElement("a");
    a.download = `faded_${mode}.png`;
    a.href = canvasRef.current.toDataURL("image/png");
    a.click();
  };

  // === PATH-BASED TRACE + SVG MASK ===
  const exportSVGWithMask = () => {
    const canvas = canvasRef.current;
    const dataURL = canvas.toDataURL("image/png");

    // Trace current canvas (already faded preview) to smooth Bezier paths
    ImageTracer.imageToSVG(
      dataURL,
      (svgstr) => {
        const maskedSVG = injectMaskIntoSVG(
          svgstr,
          canvas.width,
          canvas.height,
          {
            type: maskType,
            cxPct: maskCX,
            cyPct: maskCY,
            innerPct,
            fadePct,
            linearDir,
          }
        );

        const blob = new Blob([maskedSVG], { type: "image/svg+xml" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `vector_with_fade.svg`;
        a.click();
      },
      {
        // Vectorization tuned for high-contrast white-on-black
        ltres: 1,
        qtres: 1,
        pathomit: 2,
        colorsampling: 0,
        numberofcolors: 2,
        mincolorratio: 0,
        colorquantcycles: 1,
        strokewidth: 0,
        linefilter: true,
        rightangleenhance: true,
        // ensure fills are white shapes on transparent bg
        // (ImageTracer outputs its own palette; 2-color forces white/black)
      }
    );
  };

  // Inject <defs> with <mask> and wrap original vector paths in <g mask="">
  const injectMaskIntoSVG = (svgstr, w, h, opts) => {
    // Build defs for mask
    const { type, cxPct, cyPct, innerPct, fadePct, linearDir } = opts;

    // Convert percentages to SVG gradient attributes
    const cx = `${cxPct}%`;
    const cy = `${cyPct}%`;

    // For radial: solid center until innerPct, then fade over fadePct, then transparent
    const stopSolid = Math.max(0, Math.min(100, innerPct));
    const stopFadeEnd = Math.max(0, Math.min(100, innerPct + fadePct));

    const radialDefs = `
      <radialGradient id="fadeGrad" cx="${cx}" cy="${cy}" r="70%">
        <stop offset="0%" stop-color="white"/>
        <stop offset="${stopSolid}%" stop-color="white"/>
        <stop offset="${stopFadeEnd}%" stop-color="black"/>
        <stop offset="100%" stop-color="black"/>
      </radialGradient>
      <mask id="fadeMask" maskUnits="objectBoundingBox">
        <rect x="0" y="0" width="100%" height="100%" fill="url(#fadeGrad)"/>
      </mask>
    `;

    const linearAttrs = {
      top:   { x1: "0%", y1: "0%",  x2: "0%", y2: "100%" },
      bottom:{ x1: "0%", y1: "100%",x2: "0%", y2: "0%"   },
      left:  { x1: "0%", y1: "0%",  x2: "100%", y2: "0%" },
      right: { x1: "100%",y1: "0%", x2: "0%", y2: "0%"   }
    }[linearDir] || { x1: "0%", y1: "0%", x2: "0%", y2: "100%" };

    const linearDefs = `
      <linearGradient id="fadeGrad" x1="${linearAttrs.x1}" y1="${linearAttrs.y1}" x2="${linearAttrs.x2}" y2="${linearAttrs.y2}">
        <stop offset="0%" stop-color="white"/>
        <stop offset="${stopSolid}%" stop-color="white"/>
        <stop offset="${stopFadeEnd}%" stop-color="black"/>
        <stop offset="100%" stop-color="black"/>
      </linearGradient>
      <mask id="fadeMask" maskUnits="objectBoundingBox">
        <rect x="0" y="0" width="100%" height="100%" fill="url(#fadeGrad)"/>
      </mask>
    `;

    const defs = `<defs>${type === "radial" ? radialDefs : linearDefs}</defs>`;

    // Insert <defs> right after opening <svg ...>
    const svgOpenTagMatch = svgstr.match(/^<svg[^>]*>/i);
    if (!svgOpenTagMatch) return svgstr; // fallback
    const openTag = svgOpenTagMatch[0];

    // Wrap all existing content (after <svg>) into a masked group
    const content = svgstr.replace(openTag, "").replace(/<\/svg>\s*$/i, "");
    const maskedGroup = `<g mask="url(#fadeMask)">${content}</g>`;

    // Rebuild SVG with defs + masked group
    const rebuilt =
      openTag.replace(/>$/, ` width="${w}" height="${h}">`) +
      defs +
      maskedGroup +
      `</svg>`;
    return rebuilt;
  };

  return (
    <div style={{ padding: 20, fontFamily: "sans-serif" }}>
      <h1>Fade & Vector Tool — SVG Mask (Scalable Fade)</h1>

      <input type="file" onChange={handleImageUpload} accept="image/*" />

      <div style={{ marginTop: 12 }}>
        <label>Canvas Preview Mode: </label>
        <select value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="alpha">Alpha Fade (preview)</option>
          <option value="halftone">Halftone Fade (preview)</option>
        </select>
      </div>

      <div style={{ marginTop: 16 }}>
        <label>Preview Fade Radius: </label>
        <input
          type="range"
          min="0"
          max="300"
          value={fadeRadius}
          onChange={(e) => setFadeRadius(Number(e.target.value))}
        />
      </div>

      <hr style={{ margin: "18px 0" }} />

      <h3>SVG Mask Controls (affect the exported SVG)</h3>
      <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(2, minmax(220px, 1fr))" }}>
        <label>
          Mask Type:
          <select value={maskType} onChange={(e) => setMaskType(e.target.value)} style={{ marginLeft: 8 }}>
            <option value="radial">Radial (omni fade)</option>
            <option value="linear">Linear (directional)</option>
          </select>
        </label>

        <label>
          Linear Direction:
          <select value={linearDir} onChange={(e) => setLinearDir(e.target.value)} style={{ marginLeft: 8 }}>
            <option value="bottom">Bottom → Up</option>
            <option value="top">Top → Down</option>
            <option value="left">Left → Right</option>
            <option value="right">Right → Left</option>
          </select>
        </label>

        <label>
          Center X (%):
          <input type="number" value={maskCX} onChange={(e) => setMaskCX(Number(e.target.value))} min="0" max="100" />
        </label>
        <label>
          Center Y (%):
          <input type="number" value={maskCY} onChange={(e) => setMaskCY(Number(e.target.value))} min="0" max="100" />
        </label>

        <label>
          Inner Solid (%):
          <input type="number" value={innerPct} onChange={(e) => setInnerPct(Number(e.target.value))} min="0" max="100" />
        </label>
        <label>
          Fade Width (%):
          <input type="number" value={fadePct} onChange={(e) => setFadePct(Number(e.target.value))} min="1" max="100" />
        </label>
      </div>

      <canvas ref={canvasRef} style={{ border: "1px solid #333", marginTop: 18, maxWidth: "100%" }} />

      <div style={{ marginTop: 12 }}>
        <button onClick={downloadPNG}>Download PNG</button>
        <button onClick={exportSVGWithMask} style={{ marginLeft: 10 }}>Download SVG (with scalable fade)</button>
      </div>

      <p style={{ marginTop: 12, color: "#666" }}>
        Tip: The canvas shows a quick raster preview. The **exported SVG** has the real, scalable fade via an SVG mask.
      </p>
    </div>
  );
}
