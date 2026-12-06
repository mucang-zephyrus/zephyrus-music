export interface StyleFontWeight {
  min: number;
  default: number;
  max: number;
}

const validWeight = (weight: number) => Number.isFinite(weight) && weight >= 1 && weight <= 1000;

export async function inspectStyleFontWeight(bytes: ArrayBuffer): Promise<StyleFontWeight> {
  try {
    const { create } = await import('fontkit');
    const font = create(new Uint8Array(bytes));
    const axis = font.variationAxes?.wght;
    if (
      axis &&
      [axis.min, axis.default, axis.max].every(validWeight) &&
      axis.min <= axis.default &&
      axis.default <= axis.max &&
      axis.min < axis.max
    )
      return { min: axis.min, default: axis.default, max: axis.max };

    const weight = font['OS/2']?.usWeightClass ?? 400;
    return fixedWeight(validWeight(weight) ? weight : 400);
  } catch {
    // Let the browser render supported fonts even if their metadata cannot be read.
    return fixedWeight(400);
  }
}

function fixedWeight(weight: number): StyleFontWeight {
  return { min: weight, default: weight, max: weight };
}

export function styleFontWeightDescriptor(weight: StyleFontWeight): string {
  return weight.min === weight.max ? `${weight.min}` : `${weight.min} ${weight.max}`;
}

export function resolveStyleFontWeight(weight: number, supported?: StyleFontWeight): number {
  return supported ? Math.min(supported.max, Math.max(supported.min, weight)) : weight;
}
