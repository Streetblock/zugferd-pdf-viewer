import test from 'node:test';
import assert from 'node:assert/strict';
import { decimalText as text, parseDecimal as d, percentOf, roundMoney } from '../src/xml-validator/decimal.mjs';

test('Decimal input stays exact beyond double precision and rejects excessive or ambiguous input', () => {
    assert.equal(text(d('9007199254740993.99') + d('.01')), '9007199254740994.00');
    assert.equal(text(d('.10') + d('+.2')), '0.30');
    assert.equal(text(d('-0.00')), '0.00');
    assert.equal(text(d('001.')), '1.00');
    assert.equal(text(d('000.0000012300')), '0.00000123');
    assert.equal(text(d('9'.repeat(64) + '.' + '1'.repeat(64))), '9'.repeat(64) + '.' + '1'.repeat(64));
    for (const x of [undefined, null, '', ' ', '.', '-.', '+', '1e2', '1,00', '1.2.3', 'NaN', '1 2',
        '0'.repeat(65), '0.' + '1'.repeat(65), '1'.repeat(500000), 1.5]) assert.equal(d(x), null);
});

test('Round only the complete ratio, symmetrically at a positive and negative half cent', () => {
    for (const sign of [-1n, 1n]) {
        assert.equal(percentOf(sign * d('100.50'), d('19')), sign * d('19.10'));
        assert.equal(percentOf(sign * d('100.49999999999999999999999'), d('19')), sign * d('19.09'));
        assert.equal(roundMoney(sign * d('2') * d('1'), d('3')), sign * d('0.67'));
        assert.equal(roundMoney(sign * d('0.005')), sign * d('0.01'));
        assert.equal(roundMoney(sign * d('0.00499999999999999999999')), 0n);
    }
    assert.equal(roundMoney(d('1'), 0n), null);
    assert.equal(roundMoney(d('1'), d('-1')), null);
    assert.equal(percentOf(null, 0n), null);
});
