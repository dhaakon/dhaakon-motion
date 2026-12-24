import React, { useEffect } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../docs/src/App';
import { navigate } from '../../docs/src/router';
import { DemoViewport } from '../../docs/src/components/DemoViewport';
import ApiPage from '../../docs/src/pages/ApiPage';

const log = vi.hoisted(() => [] as string[]);
vi.mock('../../docs/src/routes', () => ({ routes: [
  { path: '/', title: 'Overview', label: 'Overview', group: 'Start', description: 'Static overview', source: 'src/index.ts', test: 'tests/dist', component: () => <p>Home page</p> },
  { path: '/transport', title: 'Transport', label: 'Transport', group: 'Features', description: 'Time controls', source: 'src/transport.ts', test: 'tests/core/transport.test.ts', component: () => {
    useEffect(() => { log.push('mounted'); return () => { log.push('disposed'); }; }, []);
    return <p>Transport page</p>;
  } },
] }));

beforeEach(() => {
  log.length = 0;
  window.history.replaceState({}, '', '/');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test('navigation mounts only the selected page and disposes it when leaving', () => {
  render(<App version="test"/>);
  expect(log).toEqual([]);
  fireEvent.click(screen.getByRole('link', { name: /^Transport\s*↗$/ }));
  expect(screen.getByText('Transport page')).toBeTruthy();
  expect(document.title).toBe('Transport — Dhaakon Motion');
  expect(log).toEqual(['mounted']);
  act(() => navigate('/'));
  expect(screen.queryByText('Transport page')).toBeNull();
  expect(log).toEqual(['mounted', 'disposed']);
});

test('legacy links canonicalize, and unknown routes offer recovery', () => {
  window.history.replaceState({}, '', '/#transport');
  render(<App version="test"/>);
  expect(window.location.pathname).toBe('/transport');
  expect(window.location.hash).toBe('');
  act(() => navigate('/missing'));
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('off the timeline');
  expect(log.at(-1)).toBe('disposed');
});

test('viewport suspension cancels the visual owner and disconnects its observer', () => {
  let intersect!: (entries: Array<{ isIntersecting: boolean }>) => void;
  const disconnect = vi.fn();
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: typeof intersect) { intersect = callback; }
    observe() {}
    disconnect = disconnect;
  });
  function Visual() {
    useEffect(() => { log.push('mounted'); return () => { log.push('disposed'); }; }, []);
    return <canvas data-testid="visual"/>;
  }
  const view = render(<DemoViewport label="test"><Visual/></DemoViewport>);
  expect(log).toEqual([]);
  act(() => intersect([{ isIntersecting: true }]));
  expect(log).toEqual(['mounted']);
  fireEvent.click(screen.getByRole('button', { name: 'Suspend demo' }));
  expect(log).toEqual(['mounted', 'disposed']);
  fireEvent.click(screen.getByRole('button', { name: 'Start demo' }));
  act(() => intersect([{ isIntersecting: false }]));
  expect(log).toEqual(['mounted', 'disposed', 'mounted', 'disposed']);
  view.unmount();
  expect(disconnect).toHaveBeenCalledOnce();
});

test('continuous visuals require explicit start under reduced motion', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const view = render(<DemoViewport label="reduced"><canvas data-testid="visual"/></DemoViewport>);
  expect(view.queryByTestId('visual')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Start demo' }));
  expect(view.getByTestId('visual')).toBeTruthy();
});

test('the API page renders the generated reference, filters it, and reports a failed load', async () => {
  const reference = {
    package: '@dhaakon/motion', version: '9.9.9',
    entries: [{ name: '@dhaakon/motion/react', source: 'src/react.tsx', summary: '', exports: [
      { name: 'useTween', kind: 'function', value: true, signature: 'function useTween(from: number, to: number): UseTweenResult<number>', summary: 'Animate a value.', source: 'src/react.tsx:109' },
      { name: 'TweenControls', kind: 'interface', value: false, signature: 'interface TweenControls<T>', summary: '', source: 'src/react.tsx:80', members: [{ name: 'seek', signature: 'seek(progress: number): void', summary: '`progress` is 0..1.' }] },
    ] }],
    assets: [{ name: '@dhaakon/motion/schemas/*', target: './schemas/*' }],
  };
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => reference })));
  const view = render(<ApiPage/>);
  expect((await screen.findByTestId('api-totals')).textContent).toContain('9.9.9: 1 runtime exports and 1 types across 1 entry points');
  expect(fetch).toHaveBeenCalledWith('/api-reference.json', expect.anything());
  expect(view.container.querySelectorAll('.api-export')).toHaveLength(2);
  expect(screen.getByText('function useTween(from: number, to: number): UseTweenResult<number>')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'src/react.tsx:109 ↗' }).getAttribute('href')).toBe('https://github.com/dhaakon/dhaakon-motion/blob/main/src/react.tsx#L109');
  // A member name finds the type that declares it, and opens it.
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'SEEK' } });
  const found = view.container.querySelectorAll('.api-export');
  expect(found).toHaveLength(1);
  expect(found[0].hasAttribute('open')).toBe(true);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing-like-this' } });
  expect(screen.getByText('Nothing is exported under that name.')).toBeTruthy();
  view.unmount();

  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));
  render(<ApiPage/>);
  expect((await screen.findByRole('alert')).textContent).toContain('HTTP 404');
});
