import { useMemo } from "react";
import { Shape } from "three";
import type { AuditoriumLayout } from "./room-surfaces";

function balconyRow(width: number, depth: number, inset: number, rowWidth: number) {
  const shape = new Shape();
  const x = width / 2 - inset;
  const front = depth * 0.32;
  const rear = -depth / 2 + inset;
  const corner = Math.min(width, depth) * 0.15;
  const inner = x - rowWidth;
  shape.moveTo(-x, front);
  shape.lineTo(-x, rear + corner);
  shape.lineTo(-x + corner, rear);
  shape.lineTo(x - corner, rear);
  shape.lineTo(x, rear + corner);
  shape.lineTo(x, front);
  shape.lineTo(inner, front);
  shape.lineTo(inner, rear + corner + rowWidth * 0.42);
  shape.lineTo(x - corner - rowWidth * 0.42, rear + rowWidth);
  shape.lineTo(-x + corner + rowWidth * 0.42, rear + rowWidth);
  shape.lineTo(-inner, rear + corner + rowWidth * 0.42);
  shape.lineTo(-inner, front);
  shape.closePath();
  return shape;
}

export function AuditoriumBalconies({ layout }: { layout: AuditoriumLayout }) {
  const { width, depth, balconyHeights } = layout;
  const rows = useMemo(() => {
    const rowWidth = Math.min(width, depth) * 0.026;
    return Array.from({ length: 5 }, (_, i) => balconyRow(width, depth, i * rowWidth, rowWidth));
  }, [width, depth]);
  return balconyHeights.map((height) => (
    <group key={height} name="Auditorium balcony">
      {rows.map((shape, index) => (
        <mesh key={index} position={[0, height - 0.5, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <extrudeGeometry args={[shape, { depth: (rows.length - index) * 0.2 + 0.5, bevelEnabled: false }]} />
          <meshStandardMaterial color={index === rows.length - 1 ? "#484048" : "#33282d"} roughness={0.92} />
        </mesh>
      ))}
    </group>
  ));
}
