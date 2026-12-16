/* ══ LA GUÍA CON SHIFT (sacada de app.js, CAMINO_ESTABILIDAD §3.2) ══
   Con Shift apretado, el primer tramo del trazo se pega al ángulo de 15° más
   cercano (si está a menos de GUIDE_THRESHOLD grados) y se ve una guía punteada.
   Script clásico: las funciones quedan globales, como cuando vivían en app.js
   (paralelas y app.js llaman a _hideGuideLine). SVGNS es de app.js y se lee al
   llamar, no al cargar. */
let GUIDE_LINE = null; // Elemento SVG para la guía visual (línea punteada)
let GUIDE_SNAP_ANGLE = null; // Ángulo al que se está snappeando
let GUIDE_ACTIVE = false; // Si hay una guía activa

// Configuración de guías: ángulos permitidos (en grados) y umbral de detección
const GUIDE_ANGLES = [0, 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180, 195, 210, 225, 240, 255, 270, 285, 300, 315, 330, 345];
const GUIDE_THRESHOLD = 5; // Grados de tolerancia para activar la guía
const GUIDE_COLOR = "#FF5722"; // Color de la guía
const GUIDE_OPACITY = 0.5; // Opacidad de la guía

// Función para calcular el ángulo entre dos puntos (en grados)
function _calculateAngle(x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const angleRad = Math.atan2(dy, dx);
  return (angleRad * 180 / Math.PI + 360) % 360;
}

// Función para encontrar el ángulo más cercano en GUIDE_ANGLES
function _findClosestGuideAngle(angle) {
  let closestAngle = null;
  let minDiff = Infinity;
  for (const guideAngle of GUIDE_ANGLES) {
    const diff = Math.min(Math.abs(angle - guideAngle), 360 - Math.abs(angle - guideAngle));
    if (diff < minDiff) {
      minDiff = diff;
      closestAngle = guideAngle;
    }
  }
  return { angle: closestAngle, diff: minDiff };
}

// Función para mostrar la guía visual
function _showGuideLine(svg, x1, y1, x2, y2, angle) {
  _hideGuideLine();
  GUIDE_LINE = document.createElementNS(SVGNS, "line");
  GUIDE_LINE.setAttribute("x1", x1.toFixed(1));
  GUIDE_LINE.setAttribute("y1", y1.toFixed(1));
  GUIDE_LINE.setAttribute("x2", x2.toFixed(1));
  GUIDE_LINE.setAttribute("y2", y2.toFixed(1));
  GUIDE_LINE.setAttribute("stroke", GUIDE_COLOR);
  GUIDE_LINE.setAttribute("stroke-width", "1");
  GUIDE_LINE.setAttribute("stroke-dasharray", "5,5");
  GUIDE_LINE.setAttribute("opacity", GUIDE_OPACITY);
  GUIDE_LINE.setAttribute("class", "dz-guide-line dz-penui");   // guía de pantalla: no se guarda ni la adopta el plano Línea
  GUIDE_LINE.setAttribute("data-angle", angle);
  svg.appendChild(GUIDE_LINE);
  GUIDE_ACTIVE = true;
  GUIDE_SNAP_ANGLE = angle;
}

// Función para ocultar la guía visual
function _hideGuideLine() {
  if (GUIDE_LINE) {
    GUIDE_LINE.remove();
    GUIDE_LINE = null;
  }
  GUIDE_ACTIVE = false;
  GUIDE_SNAP_ANGLE = null;
}

// Función para calcular el punto final ajustado a la guía
function _snapToGuide(startX, startY, currentX, currentY, angle) {
  const angleRad = angle * Math.PI / 180;
  const dx = currentX - startX;
  const dy = currentY - startY;
  const length = Math.hypot(dx, dy);
  const snappedX = startX + length * Math.cos(angleRad);
  const snappedY = startY + length * Math.sin(angleRad);
  return { x: snappedX, y: snappedY };
}

/** El segundo punto del trazo con Shift: lo pega a la guía si está cerca. Devuelve {x, y}. */
function dzGuiaShift(track, x, y) {
  if (!track.shiftPressed || track.pts.length !== 1) return { x, y };
  const angle = _calculateAngle(track.startX, track.startY, x, y);
  const { angle: closestAngle, diff } = _findClosestGuideAngle(angle);
  if (diff > GUIDE_THRESHOLD) { _hideGuideLine(); return { x, y }; }
  const svg = track.el.parentNode;
  if (!svg) return { x, y };
  const snapped = _snapToGuide(track.startX, track.startY, x, y, closestAngle);
  _showGuideLine(svg, track.startX, track.startY, snapped.x, snapped.y, closestAngle);
  return snapped;
}
