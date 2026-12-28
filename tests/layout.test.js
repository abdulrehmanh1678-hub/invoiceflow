import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

// jsdom doesn't lay pages out, but it does work out which style rule wins, and that is what went wrong each time.
const css = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
const style = (body, selector) => {
  const { window } = new JSDOM(`<style>${css}</style>${body}`);
  return window.getComputedStyle(window.document.querySelector(selector));
};

test('cards that stand side by side start at the same height', () => {
  for (const parent of ['stats', 'split']) {
    const pair = `<div class="${parent}"><div class="card"></div><div class="card" id="second"></div></div>`;
    assert.equal(style(pair, '#second').marginTop, '0px', parent);
  }
  assert.equal(style('<div class="card"></div><div class="card" id="second"></div>', '#second').marginTop, '16px');
});

test('the message at the bottom is hidden until there is one', () => {
  assert.equal(style('<div class="toast"></div>', '.toast').visibility, 'hidden');
  assert.equal(style('<div class="toast show">Saved</div>', '.toast').visibility, 'visible');
});

test('the paid stamp takes its own place instead of lying over the title', () => {
  assert.equal(style('<div class="stamp">PAID</div>', '.stamp').position, 'static');
});

test('a column of amounts has its heading on the same side', () => {
  for (const name of ['table', 'items', 'paper-items']) {
    const table = `<table class="${name}"><tr><th class="num">Total</th></tr><tr><td class="num">$1.00</td></tr></table>`;
    assert.equal(style(table, 'th').textAlign, 'right', name);
    assert.equal(style(table, 'td').textAlign, 'right', name);
  }
});
