// Fixed-point coefficients. No input is rounded to fit the representation.
// Bounds limit both BigInt allocation and work on untrusted XML values.
const places = 64;
export const ONE = 10n ** BigInt(places);
const cent = ONE / 100n;

export function parseDecimal(value) {
    if (typeof value !== 'string' || value.length > 130) return null;
    const match = /^([+-]?)([0-9]{0,64})(?:\.([0-9]{0,64}))?$/.exec(value);
    if (!match || (!match[2] && !match[3])) return null;
    const digits = match[2] + (match[3] || '').padEnd(places, '0');
    return (match[1] === '-' ? -1n : 1n) * BigInt(digits);
}

export function decimalText(value) {
    const magnitude = value < 0n ? -value : value;
    const fraction = (magnitude % ONE).toString().padStart(places, '0').replace(/0+$/, '').padEnd(2, '0');
    return (value < 0n ? '-' : '') + (magnitude / ONE).toString() + '.' + fraction;
}

// Round the rational result once, half away from zero. In particular do
// not round a unit price per single item before multiplying the quantity.
export function roundMoney(numerator, denominator = 1n) {
    if (numerator === null || denominator === null || denominator <= 0n) return null;
    const magnitude = numerator < 0n ? -numerator : numerator;
    const divisor = denominator * cent;
    const cents = magnitude / divisor + ((magnitude % divisor) * 2n >= divisor ? 1n : 0n);
    return (numerator < 0n ? -cents : cents) * cent;
}

export function percentOf(basis, rate) {
    return basis === null || rate === null ? null : roundMoney(basis * rate, 100n * ONE);
}
