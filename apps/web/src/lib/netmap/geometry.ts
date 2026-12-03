// Geometria do editor de paredes (coordenadas em metros).
import type { Wall } from '@netmap/api/netmap'

export type Pt = { x: number; y: number }

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)

export const closestOnSegment = (p: Pt, a: Pt, b: Pt): Pt => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0
  return { x: a.x + t * dx, y: a.y + t * dy }
}

// Gruda numa ponta de parede; senão, em qualquer ponto de parede. `tol` em metros.
export const snapPoint = (p: Pt, walls: Wall[], tol: number): Pt | null => {
  let best: Pt | null = null
  let bestD = tol
  for (const w of walls)
    for (const e of [w.a, w.b]) {
      const d = dist(p, e)
      if (d < bestD) [best, bestD] = [e, d]
    }
  if (best) return { ...best }
  for (const w of walls) {
    const q = closestOnSegment(p, w.a, w.b)
    const d = dist(p, q)
    if (d < bestD) [best, bestD] = [q, d]
  }
  return best
}

// Interseção do raio start + t·dir (t > 0) com o segmento a-b
const raySegment = (start: Pt, dir: Pt, a: Pt, b: Pt): Pt | null => {
  const ex = b.x - a.x
  const ey = b.y - a.y
  const den = dir.x * ey - dir.y * ex
  if (Math.abs(den) < 1e-9) return null
  const t = ((a.x - start.x) * ey - (a.y - start.y) * ex) / den
  const u = ((a.x - start.x) * dir.y - (a.y - start.y) * dir.x) / den
  return t > 1e-6 && u >= 0 && u <= 1 ? { x: start.x + t * dir.x, y: start.y + t * dir.y } : null
}

/**
 * Ponta da parede sendo desenhada: ângulo travado em múltiplos de 45° (a não
 * ser com Shift), depois gruda numa ponta existente ou no cruzamento do raio
 * travado com uma parede, se estiver a menos de `tol` metros do cursor.
 */
export const wallEnd = (start: Pt, cursor: Pt, walls: Wall[], free: boolean, tol: number) => {
  const snapped = snapPoint(cursor, walls, tol)
  if (free) return snapped ?? cursor
  const ang = Math.atan2(cursor.y - start.y, cursor.x - start.x)
  const locked = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4)
  const dir = { x: Math.cos(locked), y: Math.sin(locked) }
  // ponta existente exatamente no ângulo travado ganha
  if (snapped && Math.abs(Math.atan2(snapped.y - start.y, snapped.x - start.x) - locked) < 1e-3) return snapped
  const len = Math.max(0, (cursor.x - start.x) * dir.x + (cursor.y - start.y) * dir.y)
  const end = { x: start.x + dir.x * len, y: start.y + dir.y * len }
  for (const w of walls) {
    const hit = raySegment(start, dir, w.a, w.b)
    if (hit && dist(hit, end) < tol) return hit
  }
  return end
}

export const direction = (a: Pt, b: Pt): Pt => {
  const d = dist(a, b) || 1
  return { x: (b.x - a.x) / d, y: (b.y - a.y) / d }
}
