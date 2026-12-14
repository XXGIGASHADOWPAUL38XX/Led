import { samples } from "./canvas-renderer";

const NOTES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const COLOR = "#a485ef";
type Point = [number, number];

export function drawSegments(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  value: unknown,
  centroids: unknown,
  notes: boolean,
) {
  context.clearRect(0, 0, width, height);
  const recent = samples(value);
  const positions = new Map<number, Point>();
  if (notes) {
    const radius = Math.max(0, Math.min(width, height) / 2 - 26);
    for (let note = 0; note < NOTES.length; note++) {
      const angle = note * Math.PI / 6;
      positions.set(note, [width / 2 + radius * Math.sin(angle), height / 2 - radius * Math.cos(angle)]);
    }
  } else {
    const data = samples(centroids);
    const points = [];
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    for (let index = 0; index + 2 < data.length; index += 3) {
      const id = Number(data[index]), x = Number(data[index + 1]), y = Number(data[index + 2]);
      if (id <= 0 || !Number.isFinite(x) || !Number.isFinite(y)) continue;
      points.push({ id, x, y });
      left = Math.min(left, x);
      right = Math.max(right, x);
      bottom = Math.min(bottom, y);
      top = Math.max(top, y);
    }
    const scale = Math.min(Math.max(1, width - 36) / Math.max(right - left, 1e-12),
                           Math.max(1, height - 36) / Math.max(top - bottom, 1e-12));
    for (const { id, x, y } of points) {
      positions.set(id, [width / 2 + (x - (left + right) / 2) * scale, height / 2 - (y - (bottom + top) / 2) * scale]);
    }
  }
  context.strokeStyle = context.fillStyle = COLOR;
  context.font = "11px system-ui";
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (const [id, point] of positions) {
    context.beginPath();
    context.arc(...point, 3.5, 0, 2 * Math.PI);
    context.fill();
    if (notes) {
      const outward = (coordinate: number, center: number) => coordinate + (coordinate - center) * 0.17;
      context.fillText(NOTES[id], outward(point[0], width / 2), outward(point[1], height / 2));
    }
  }
  let previous: Point | undefined;
  const visited = new Map<Point, number>();
  context.lineWidth = 2;
  for (let index = 0; index + 3 < recent.length; index += 4) {
    const id = Number(recent[index + 1]);
    const point = id > 0 ? positions.get(notes ? Number(recent[index + 3]) : id) : undefined;
    if (previous && point && previous !== point) {
      context.globalAlpha = 0.2 + 0.65 * index / recent.length;
      context.beginPath();
      context.moveTo(...previous);
      context.lineTo(...point);
      context.stroke();
    }
    if (point) visited.set(point, index / recent.length);
    previous = point;
  }
  for (const [point, age] of visited) {
    context.globalAlpha = 0.15 + 0.65 * age;
    context.beginPath();
    context.arc(...point, 5, 0, 2 * Math.PI);
    context.fill();
  }
  context.globalAlpha = 1;
  if (!positions.size || (notes && !visited.size)) {
    context.fillStyle = "#a1a1aa";
    context.fillText("Waiting for a matched interval", width / 2, height / 2, Math.max(1, width - 18));
  }
  if (previous) {
    context.beginPath();
    context.arc(...previous, 7, 0, 2 * Math.PI);
    context.stroke();
  }
}
