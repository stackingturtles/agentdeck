/** Source that uses every construct the CRAP tooling claims to support. */
export const SHAPES = `import type { Stats } from 'node:fs';
interface Options { a?: number }
export interface Erased { area(x: number): number }
export function overloaded(x: string): string;
export function overloaded(x: number): number;
export function overloaded(x: string | number): string | number {
  return typeof x === 'string' ? (x as string) : x!;
}
export const arrow = (x: number): number => (x > 1 ? x : 0);
export const curried = (a: number) => (b: number): number => a + b;
export const nested = [(a: number) => (b: number) => (c: number) => a ? b : c, () => () => ({ a: 1 })];
export abstract class Base {
  abstract erased(): void;
  protected n: number;
  constructor(n: number = 3, options: Options = {}) { this.n = n + (options.a ?? 0); }
  get value(): number { return this.n; }
  set value(v: number) { if (v) this.n = v; }
  static async *stream(): AsyncGenerator<number> { yield 1; }
  handler = (s: Stats | null): boolean => s !== null && s.size > 0;
}
export const object = {
  method(a: number, { b = 2, c }: { b?: number; c?: number } = {}): number { return (a || b) || (c as number); },
  named: function inner(): void {},
};
export function busy(kind: 'a' | 'b' | 'c', xs: number[], options?: Options): number {
  switch (kind) { case 'a': case 'b': return 1; default: break; }
  for (const x of xs) if (x > 2) return x;
  let z = options?.a;
  z ??= 4;
  while (z > 9) z--;
  try { JSON.parse('{'); } catch { z = 1; }
  if (z === 1 && (xs.length || kind)) { z = 2; } else if (z) z = 3;
  return xs.map((x) => x + 1).filter((x) => x > 1 && x < 5).length + z;
}
export default (): void => {};
`;
