// Independent 6.2.8.3 expectations for the older image and resource fixtures.
// Most of them vary the compressed data after SIZ, leaving a valid JP2 header.
import assert from 'node:assert/strict';
import { makePdfaJpxAlphaCases } from './pdfa-jpx-alpha-cases.mjs';
import { makePdfaJpxApplicabilityCases } from './pdfa-jpx-applicability-cases.mjs';
import { makePdfaJpxCodestreamCases } from './pdfa-jpx-codestream-cases.mjs';
import { makePdfaJpxOpenEndedCases } from './pdfa-jpx-open-ended-cases.mjs';
import { makePdfaJpxRulesCases } from './pdfa-jpx-rules-cases.mjs';

export const jpxIds = [1, 2, 3, 4, 5].map(n => '6.2.8.3-' + n);
const values = status => Object.fromEntries(jpxIds.map(id => [id, status]));
const passed = values('pass');
const open = values('unknown');
const absent = values('not-applicable');
const channelFailure = { ...passed, '6.2.8.3-1': 'fail' };
const depthFailure = { ...passed, '6.2.8.3-5': 'fail' };
const unreadable = { ...channelFailure, '6.2.8.3-5': 'fail' };

export function makePdfaJpxReferenceCases(xml) {
    const overrides = new Map();
    function group(expect, reference, names) {
        for (const name of names) {
            assert.ok(!overrides.has(name), name);
            overrides.set(name, { expect, reference });
        }
    }
    // veraPDF 1.30.2 counts components here, including explicit opacity.
    group(passed, channelFailure, [
        'gray plus alpha JP2 has one color and one opacity channel',
        'jpx-applicability-soft-mask.pdf',
    ]);
    group(channelFailure, passed, ['multiple distinct opacity channels cannot establish one image mask']);
    group({ ...passed, '6.2.8.3-1': 'unknown' }, passed, [
        'mixed channel roles remain outside the supported mapping',
        'an out-of-range channel definition is malformed',
        'a reserved channel type is malformed',
        'an unspecified channel interpretation stays open',
        'channel-definition records must fit their box',
    ]);
    // This fixture includes a Bits Per Component box.
    group(depthFailure, depthFailure, ['an embedded opacity channel must have unsigned samples']);
    // The local reader can recover the JP2 bytes behind these filter chains.
    group(passed, unreadable, [
        'Flate-wrapped JP2 retains its original alpha mapping',
        'a strict ASCIIHexDecode chain exposes the original JP2 data',
        'Flate-wrapped JP2 preserves its original codestream envelope',
        'Flate-wrapped JP2 retains evidence for an open final tile part',
        'jpx-applicability-array.pdf',
    ]);
    group(open, unreadable, [
        'JP2 signature bytes must match the format identifier',
        'the fixed JP2 signature cannot use an extended box header',
        'a truncated box header cannot establish JP2 alpha metadata',
        'a raw JPEG 2000 codestream has no JP2 opacity declaration',
    ]);
    // No reliable direct component mapping or usable original header.
    group(open, passed, [
        'a truncated declared codestream box cannot pass alpha metadata checks',
        'image-header and codestream dimensions must agree',
        'a zero-length child cannot extend beyond a finite JP2 header',
        'JP2 uses the first codestream when further codestream boxes are present',
        'a palette requires channel mapping beyond this alpha inspection',
        'component mapping keeps opacity interpretation open',
        'JPX branding requires a broader compositing model',
        'JPX compositing layer metadata stays open',
        'a reader-ignored filter cannot establish original JP2 bytes',
        'JP2 metadata beyond the inspection byte budget stays open',
        'malformed SIZ affects both component and codestream evidence',
        'missing SOC affects both component and codestream evidence',
    ]);
    group(open, absent, ['an abbreviated reader filter cannot establish the declared JPX path']);

    const legacy = [
        ...makePdfaJpxAlphaCases(xml), ...makePdfaJpxCodestreamCases(xml), ...makePdfaJpxOpenEndedCases(xml),
        ...makePdfaJpxApplicabilityCases(xml),
    ].map(input => {
        const override = overrides.get(input.name);
        overrides.delete(input.name);
        // Scope cases already specify all five local statuses and reference counts.
        const expect = { ...(override?.expect ?? passed), ...input.expect };
        const reference = override?.reference ?? (input.referenceCounts?.[jpxIds[0]] === 0 ? absent : passed);
        return { ...input, expect, reference };
    });
    assert.deepEqual([...overrides.keys()], [], 'Obsolete JPEG 2000 exceptions');
    return [...legacy, ...makePdfaJpxRulesCases(xml)];
}
