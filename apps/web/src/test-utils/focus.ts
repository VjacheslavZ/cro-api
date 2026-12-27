import { Fragment, StrictMode, type ExoticComponent, type ReactNode } from 'react';
import { configure } from '@testing-library/react';

/** A component that wraps the UI under test: `StrictMode` or a plain `Fragment`. */
export type RenderWrapper = ExoticComponent<{ children?: ReactNode }>;

/**
 * Both render modes for `describe.each`: development (`StrictMode`, which mounts every
 * component, simulates an unmount and mounts it again) and production (no `StrictMode`).
 */
export const RENDER_MODES: [label: string, Wrapper: RenderWrapper][] = [
  ['with StrictMode', StrictMode],
  ['without StrictMode', Fragment],
];

/**
 * Registers `beforeEach` / `afterEach` hooks that make every `render` of the block put
 * `StrictMode` at the very root when `Wrapper` is `StrictMode`, as `main.tsx` does.
 *
 * Wrapping only the UI in `<StrictMode>` is not enough: `renderWithProviders` puts it below
 * the Redux and router providers, and React double-invokes the effects of a newly mounted
 * subtree only when the root of that subtree is inside `StrictMode`, so the first mount
 * would run its effects once. Items mounted later inside `<Wrapper>` are double-invoked
 * either way.
 */
export function applyRenderMode(Wrapper: RenderWrapper): void {
  beforeEach(() => configure({ reactStrictMode: Wrapper === StrictMode }));
  afterEach(() => configure({ reactStrictMode: false }));
}

/** True for the hidden input that `keyboard-keeper` parks focus on. */
export function isKeyboardKeeper(el: Element | null): boolean {
  return el?.tagName === 'INPUT' && el.getAttribute('aria-hidden') === 'true';
}

export interface FocusEventRecord {
  type: 'focusin' | 'focusout';
  target: EventTarget | null;
  relatedTarget: EventTarget | null;
  /** Whether `target` was still in the DOM when the event fired. */
  connected: boolean;
  /** `document.activeElement` when the event fired. */
  activeElement: Element | null;
}

/**
 * Records every `focusin` / `focusout` on `document` in the order they fire.
 * @returns The live log and a function that removes the listeners
 */
export function recordFocusEvents(): { log: FocusEventRecord[]; dispose: () => void } {
  const log: FocusEventRecord[] = [];
  const listener = (e: FocusEvent) => {
    log.push({
      type: e.type as FocusEventRecord['type'],
      target: e.target,
      relatedTarget: e.relatedTarget,
      connected: e.target instanceof Node && e.target.isConnected,
      activeElement: document.activeElement,
    });
  };
  document.addEventListener('focusin', listener);
  document.addEventListener('focusout', listener);
  return {
    log,
    dispose: () => {
      document.removeEventListener('focusin', listener);
      document.removeEventListener('focusout', listener);
    },
  };
}
