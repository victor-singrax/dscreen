import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { GripHorizontal, MoveDiagonal2 } from 'lucide-react';
import './camera-overlay.css';

export type CameraLayout = { x: number; y: number; width: number };
const defaultLayout: CameraLayout = { x: .97, y: .95, width: .27 };
const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value));

export function CameraOverlay({ name, children, layout, onChange }: {
  name: string; children: ReactNode; layout?: CameraLayout; onChange: (layout: CameraLayout) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: 'move' | 'resize'; id: number; x: number; y: number; box: DOMRect; container: DOMRect } | null>(null);
  const [active, setActive] = useState(false);
  const current = layout ?? defaultLayout;

  function start(event: PointerEvent<HTMLButtonElement>, mode: 'move' | 'resize') {
    if (event.button !== 0 || drag.current || !box.current?.parentElement) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, mode, x: event.clientX, y: event.clientY,
      box: box.current.getBoundingClientRect(), container: box.current.parentElement.getBoundingClientRect() };
    setActive(true);
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const initial = drag.current;
    if (!initial || initial.id !== event.pointerId) return;
    const { box, container } = initial;
    const dx = event.clientX - initial.x, dy = event.clientY - initial.y;
    let left = box.left - container.left, top = box.top - container.top;
    let width = box.width;
    if (initial.mode === 'move') {
      left += dx;
      top += dy;
    } else {
      const maxWidth = Math.min(container.width * .65, container.height * .85 * 16 / 9);
      const minWidth = Math.min(maxWidth, Math.max(container.width * .15, 80));
      width = clamp(width + (dx + dy * 16 / 9) / 2, minWidth, maxWidth);
    }
    const freeX = Math.max(1, container.width - width);
    const freeY = Math.max(1, container.height - width * 9 / 16);
    onChange({ x: clamp(left / freeX), y: clamp(top / freeY), width: width / container.width });
  }

  function finish(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    setActive(false);
  }

  function key(event: KeyboardEvent<HTMLButtonElement>, mode: 'move' | 'resize') {
    const dx = event.key === 'ArrowLeft' ? -1 : Number(event.key === 'ArrowRight');
    const dy = event.key === 'ArrowUp' ? -1 : Number(event.key === 'ArrowDown');
    if (!dx && !dy) return;
    event.preventDefault();
    const step = event.shiftKey ? .08 : .025;
    if (mode === 'move') onChange({ ...current, x: clamp(current.x + dx * step), y: clamp(current.y + dy * step) });
    else onChange({ ...current, width: clamp(current.width + (dx || dy) * step, .15, .65) });
  }

  return <div ref={box} className={`camera-overlay${active ? ' adjusting' : ''}`} style={{
    left: `${current.x * 100}%`, top: `${current.y * 100}%`, width: `${current.width * 100}%`,
    transform: `translate(${-current.x * 100}%, ${-current.y * 100}%)`,
  }} aria-label={`Câmera de ${name}`}>
    {children}
    <button type="button" className="camera-handle camera-move" aria-label={`Mover câmera de ${name}`}
      title="Arrastar câmera ou usar as setas" onPointerDown={event => start(event, 'move')}
      onPointerMove={move} onLostPointerCapture={finish} onKeyDown={event => key(event, 'move')}><GripHorizontal size={16}/></button>
    <button type="button" className="camera-handle camera-resize" aria-label={`Redimensionar câmera de ${name}`}
      title="Arrastar para redimensionar ou usar as setas" onPointerDown={event => start(event, 'resize')}
      onPointerMove={move} onLostPointerCapture={finish} onKeyDown={event => key(event, 'resize')}><MoveDiagonal2 size={15}/></button>
  </div>;
}
