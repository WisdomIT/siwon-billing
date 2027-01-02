import { describe, expect, it } from 'vitest';
import { parseZoom } from './zoom';

describe('화면 배율', () => {
  it('목록에 있는 값만 쓰고 나머지는 100%', () => {
    expect(parseZoom('125')).toBe(125);
    expect(parseZoom('80')).toBe(80);
    expect(parseZoom(null)).toBe(100);
    expect(parseZoom('')).toBe(100);
    expect(parseZoom('300')).toBe(100);
    expect(parseZoom('abc')).toBe(100);
  });
});
