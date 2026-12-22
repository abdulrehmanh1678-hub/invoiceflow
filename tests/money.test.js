import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allocate, currencyDigits, formatMoney, fromMinor, parseScaled, roundHalfAwayFromZero, toMinor,
} from '../js/money.js';

test('currencyDigits knows zero- and three-decimal currencies', () => {
  assert.equal(currencyDigits('USD'), 2);
  assert.equal(currencyDigits('eur'), 2);
  assert.equal(currencyDigits('JPY'), 0);
  assert.equal(currencyDigits('KWD'), 3);
  assert.equal(currencyDigits('NOT_A_CODE'), 2);
});

test('parseScaled parses strings exactly, without float drift', () => {
  assert.equal(parseScaled('0.1', 2), 10);
  assert.equal(parseScaled('0.2', 2), 20);
  assert.equal(parseScaled('1,234.56', 2), 123456);
  assert.equal(parseScaled(' 12 ', 2), 1200);
  assert.equal(parseScaled('.5', 2), 50);
  assert.equal(parseScaled('7.', 2), 700);
  assert.equal(parseScaled('-3.25', 2), -325);
  assert.equal(parseScaled('', 2), 0);
  assert.equal(parseScaled(null, 2), 0);
  assert.equal(parseScaled(19.99, 2), 1999);
});

test('parseScaled rounds the extra digit half away from zero', () => {
  assert.equal(parseScaled('1.005', 2), 101);
  assert.equal(parseScaled('1.004', 2), 100);
  assert.equal(parseScaled('-1.005', 2), -101);
  assert.equal(parseScaled('2.5', 0), 3);
});

test('parseScaled rejects junk', () => {
  for (const bad of ['abc', '1.2.3', '12a', '.', '-', '$5', Infinity, NaN]) {
    assert.ok(Number.isNaN(parseScaled(bad, 2)), `expected NaN for ${bad}`);
  }
});

test('roundHalfAwayFromZero', () => {
  assert.equal(roundHalfAwayFromZero(2.5), 3);
  assert.equal(roundHalfAwayFromZero(-2.5), -3);
  assert.equal(roundHalfAwayFromZero(2.4999), 2);
  assert.equal(roundHalfAwayFromZero(NaN), 0);
});

test('toMinor and fromMinor respect the currency', () => {
  assert.equal(toMinor('19.99', 'USD'), 1999);
  assert.equal(toMinor('1500', 'JPY'), 1500);
  assert.equal(toMinor('1500.6', 'JPY'), 1501);
  assert.equal(toMinor('1.2345', 'KWD'), 1235);
  assert.equal(fromMinor(1999, 'USD'), 19.99);
  assert.equal(fromMinor(1235, 'KWD'), 1.235);
});

test('formatMoney formats with the right symbol and decimals', () => {
  assert.equal(formatMoney(123456, 'USD'), '$1,234.56');
  assert.equal(formatMoney(1500, 'JPY'), '¥1,500');
  assert.equal(formatMoney(-500, 'USD'), '-$5.00');
  assert.match(formatMoney(100000, 'PKR'), /1,000\.00/);
  assert.match(formatMoney(1235, 'KWD'), /1\.235/);
});

test('allocate always sums to the total', () => {
  assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(allocate(10, [0, 0]), [0, 0]);
  assert.deepEqual(allocate(7, []), []);
  assert.deepEqual(allocate(-10, [1, 1, 1]), [-4, -3, -3]);
  const parts = allocate(9999, [333, 1, 7777, 52]);
  assert.equal(parts.reduce((a, b) => a + b, 0), 9999);
});

test('allocate stays exact over many random inputs', () => {
  let seed = 42;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };
  for (let run = 0; run < 500; run += 1) {
    const weights = Array.from({ length: 1 + Math.floor(rand() * 8) }, () => Math.floor(rand() * 100000));
    const total = Math.floor(rand() * 1000000);
    const parts = allocate(total, weights);
    const expected = weights.some((w) => w > 0) ? total : 0;
    assert.equal(parts.reduce((a, b) => a + b, 0), expected);
    parts.forEach((p) => assert.ok(Number.isInteger(p) && p >= 0));
  }
});
