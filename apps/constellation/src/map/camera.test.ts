import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Camera, wheelPan, wheelZoom } from './camera';

test('modifier scrolling pans one axis in pixels, lines or pages, and Ctrl stays a pinch', () => {
  const cases: [Partial<WheelEvent>, boolean, { x: number; y: number } | null][] = [
    [{ shiftKey: true }, true, { x: -5, y: 0 }],
    [{ shiftKey: true, deltaX: 12 }, true, { x: 12, y: 0 }],
    [{ shiftKey: true, deltaMode: 2, deltaY: 1 }, true, { x: 800, y: 0 }],
    [{ metaKey: true, deltaMode: 1 }, true, { x: 0, y: -80 }],
    [{ altKey: true, deltaMode: 1 }, false, { x: 0, y: -80 }],
    [{ metaKey: true }, false, null],
    [{ altKey: true }, true, null],
    [{ ctrlKey: true }, false, null],
    [{}, true, null],
  ];
  for (const [event, mac, pan] of cases)
    assert.deepEqual(
      wheelPan({ deltaMode: 0, deltaX: 0, deltaY: -5, ...event } as WheelEvent, 800, 600, mac),
      pan,
    );
});

test('a mouse Ctrl-wheel notch zooms like a plain one, and a pinch stays fine-grained', () => {
  const zoom = (event: Partial<WheelEvent>) =>
    wheelZoom({ deltaMode: 0, ctrlKey: false, ...event } as WheelEvent);
  for (const deltaY of [100, 120, -53.5])
    assert.equal(zoom({ deltaY, ctrlKey: true }), zoom({ deltaY }));
  assert.equal(zoom({ deltaY: -400 }), 0.3);
  assert.equal(zoom({ deltaY: 3, ctrlKey: true }), -0.06);
  assert.equal(zoom({ deltaY: 20, ctrlKey: true }), -0.1);
});

test('a fit fills the safe area a panel just changed, and a moved safe area keeps what it showed', () => {
  const noop = () => {};
  const element = (box = {}) => ({
    clientWidth: 1200,
    clientHeight: 800,
    ...box,
    append: noop,
    getContext: noop,
    addEventListener: noop,
    removeEventListener: noop,
  });
  Object.assign(globalThis, {
    document: { createElement: element },
    ResizeObserver: class {
      observe() {}
    },
    SVGElement: class {},
    window: {},
  });
  const safe = element();
  const camera = new Camera(element() as never, safe as never, noop, noop, noop);
  Object.assign(safe, { offsetLeft: 300, offsetTop: 50, clientWidth: 600, clientHeight: 700 });
  const k = camera.fitScale({ left: -500, top: -300, right: 500, bottom: 300 }, 60);
  camera.flyTo({ x: 0, y: 0, k });
  assert.deepEqual([camera.t.k, camera.t.x, camera.t.y], [0.48, 600, 400]);
  Object.assign(safe, { offsetLeft: 0, clientWidth: 700 });
  camera.zoomBy(1, 0);
  assert.deepEqual([camera.t.x, camera.t.y], [400, 400]);
});
