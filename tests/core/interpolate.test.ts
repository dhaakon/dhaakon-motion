import { test, expect } from 'vitest';
import { interpolate, Line } from '@dhaakon/motion';

test('interpolates numbers, unit strings, colors, and nested objects', () => {
  expect(interpolate(10, 20, 0.25)).toBe(12.5);
  expect(interpolate('10px', '20px', 0.5)).toBe('15px');
  expect(interpolate('#000000', '#ffffff', 0.5)).toBe('rgba(128, 128, 128, 1)');
  expect(interpolate({ x: 0, scale: 1 }, { x: 100, scale: 2 }, 0.5)).toEqual({ x: 50, scale: 1.5 });
});

test('Line interpolates paired numeric arrays', () => {
  expect(new Line([0, 10], [10, 30]).value(0.5)).toEqual([5, 20]);
});

test.each([
  ['0 4px 12px #000000', '0 8px 24px #000000', '0 6px 18px #000000'],
  ['1px solid #001122', '3px solid #001122', '2px solid #001122'],
  ['0 0 4px #00e5ff', '0 0 8px #00e5ff', '0 0 6px #00e5ff'], // digits and an exponent, to a number pattern
  ['0 0 4px #1e90ff80', '0 0 8px #1e90ff80', '0 0 6px #1e90ff80'],
])('a hex colour inside a string is not read as numbers: %s to %s', (from, to, half) => {
  expect(interpolate(from, to, 0)).toBe(from);
  expect(interpolate(from, to, 0.5)).toBe(half);
  expect(interpolate(from, to, 1)).toBe(to);
});

test('colours inside a string mix as colours, in any notation, and end as written', () => {
  expect(interpolate('0 0 4px #000000', '0 0 8px #ffffff', 0.5)).toBe('0 0 6px rgba(128, 128, 128, 1)');
  expect(interpolate('0 0 4px #000', '0 0 8px rgb(255 255 255)', 0.5)).toBe('0 0 6px rgba(128, 128, 128, 1)');
  expect(interpolate('linear-gradient(#000, #fff)', 'linear-gradient(#fff, #000)', 0.5))
    .toBe('linear-gradient(rgba(128, 128, 128, 1), rgba(128, 128, 128, 1))');
  expect(interpolate('0 0 4px #000', '0 0 8px rgb(255 255 255)', 1)).toBe('0 0 8px rgb(255 255 255)');
});

test('a digit in a custom property name is part of the name', () => {
  expect(interpolate('0 0 4px var(--shade-100)', '0 0 8px var(--shade-100)', 0.5)).toBe('0 0 6px var(--shade-100)');
  // Different names are different text: there is nothing to mix, so the value switches.
  expect(['var(--gap-1)', 'var(--gap-3)']).toContain(interpolate('var(--gap-1)', 'var(--gap-3)', 0.5));
});
