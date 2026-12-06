declare module 'fontkit' {
  export function create(bytes: Uint8Array): {
    variationAxes?: Record<string, { min: number; default: number; max: number }>;
    'OS/2'?: { usWeightClass: number };
  };
}
