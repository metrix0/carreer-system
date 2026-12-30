import { useEffect, useRef, type PointerEvent } from 'react';
import { GripVertical } from 'lucide-react';
import { usePortuguese } from './language';
import s from './cv.module.css';

type Props = {
  label: string;
  index: number;
  size: number;
  group?: number;
  move: (to: number, group: number) => void;
};

// Keep the real input in place until drop so dragging doesn't interrupt editing.
// Only the handle captures the pointer. The rest of each row scrolls normally.
export function Handle({label, index, size, group = 0, move}: Props) {
  const pt = usePortuguese();
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);

  function start(e: PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0 || !e.isPrimary) return;
    const button = e.currentTarget;
    const source = button.closest<HTMLElement>('[data-item]')!;
    const scope = source.closest<HTMLElement>('[data-sort="' + source.dataset.item + '"]')!;
    const pane = scope.closest('aside')!;
    const horizontal = scope.dataset.sort === 'skill';
    const id = e.pointerId;
    let x = e.clientX, y = e.clientY;
    const startX = x, startY = y;
    let target: HTMLElement | null = null;
    let to = index, destination = group;
    let frame = 0;
    const ghost = document.createElement('div');
    ghost.className = s.dragLabel;
    ghost.textContent = label;
    button.setPointerCapture(id);

    function update() {
      const bounds = pane.getBoundingClientRect();
      const speed = Math.max(-15, Math.min(15,
        Math.min(0, y - bounds.top - 44) + Math.max(0, y - bounds.bottom + 44)));
      if (speed) pane.scrollTop += speed;
      ghost.style.left = Math.min(x+12, window.innerWidth-ghost.offsetWidth-8) + 'px';
      ghost.style.top = Math.min(y+14, window.innerHeight-42) + 'px';
      const hit = document.elementFromPoint(x, y);
      const drop = hit?.closest<HTMLElement>(horizontal ? '[data-item="skill"]' : '[data-item="' + scope.dataset.sort + '"]');
      target?.removeAttribute('data-drop');
      target = drop && scope.contains(drop) && drop !== source ? drop : null;
      if (target) {
        destination = Number(target.dataset.group ?? 0);
        to = Number(target.dataset.index);
        const empty = target.dataset.end !== undefined;
        const after = destination === group ? to > index : x > target.getBoundingClientRect().left + target.offsetWidth/2;
        if (destination !== group && after && !empty) to++;
        if (destination === group && empty) to = size-1;
        target.dataset.drop = horizontal ? (after && !empty ? 'right' : 'left') : after ? 'below' : 'above';
      }
      frame = requestAnimationFrame(update);
    }
    function track(event: globalThis.PointerEvent) {
      x = event.clientX; y = event.clientY;
      if (frame || Math.hypot(x-startX,y-startY) < 4) return;
      document.body.append(ghost);
      source.dataset.dragging = '';
      update();
    }
    function cleanup() {
      cancelAnimationFrame(frame);
      ghost.remove();
      target?.removeAttribute('data-drop');
      source.removeAttribute('data-dragging');
      button.removeEventListener('pointermove', track);
      button.removeEventListener('pointerup', finish);
      button.removeEventListener('lostpointercapture', cleanup);
      window.removeEventListener('keydown', escape);
      if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
      cancel.current = null;
    }
    function finish(event: globalThis.PointerEvent) {
      if (frame) {
        cancelAnimationFrame(frame);
        x = event.clientX; y = event.clientY;
        update();
      }
      cleanup();
      if (target && (to !== index || group !== destination)) move(to, destination);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') cleanup();
    }
    cancel.current = cleanup;
    button.addEventListener('pointermove', track);
    button.addEventListener('pointerup', finish);
    button.addEventListener('lostpointercapture', cleanup);
    window.addEventListener('keydown', escape);
  }

  return <button type="button" className={s.handle} title={pt ? 'Arraste para reordenar ou use as setas' : 'Drag to reorder or use arrow keys'}
    aria-label={pt ? `Mover ${label}, ${index+1} de ${size}` : `Move ${label}, ${index+1} of ${size}`} onPointerDown={start}
    onKeyDown={event => {
      const delta = ['ArrowUp','ArrowLeft'].includes(event.key) ? -1 :
        ['ArrowDown','ArrowRight'].includes(event.key) ? 1 : 0;
      if (!delta) return;
      event.preventDefault();
      const to = index + delta;
      if (to < 0 || to >= size) return;
      const item = event.currentTarget.closest<HTMLElement>('[data-item]')!;
      const selector = '[data-item="' + item.dataset.item + '"][data-index="' + to + '"]';
      const neighbor = item.parentElement?.querySelector<HTMLElement>(selector);
      move(to, group);
      requestAnimationFrame(() => neighbor?.querySelector('button')?.focus());
    }}><GripVertical size={16}/></button>;
}
