import { makePdfaCmapApplicabilityCases } from './pdfa-cmap-applicability-cases.mjs';
import { makePdfaColorApplicabilityCases } from './pdfa-color-applicability-cases.mjs';
import { makePdfaJpxApplicabilityCases } from './pdfa-jpx-applicability-cases.mjs';
import { makePdfaSignatureApplicabilityCases } from './pdfa-signature-applicability-cases.mjs';

export const applicabilityIds = [
    '6.1.13-9', '6.1.13-10', '6.2.4.2-2', '6.2.4.4-1', '6.2.4.4-2',
    '6.2.8.3-1', '6.2.8.3-2', '6.2.8.3-3', '6.2.8.3-4', '6.2.8.3-5',
    '6.4.3-1', '6.4.3-2', '6.4.3-3',
];

export function makePdfaApplicabilityCases(xml) {
    return [
        ...makePdfaCmapApplicabilityCases(xml),
        ...makePdfaColorApplicabilityCases(xml),
        ...makePdfaJpxApplicabilityCases(xml),
        ...makePdfaSignatureApplicabilityCases(xml),
    ];
}
