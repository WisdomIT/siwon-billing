import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION } from './index';

// M1에서 docs/TEST_CASES.md 시나리오(TC01~TC35)로 교체한다.
describe('engine scaffold', () => {
  it('exposes an engine version', () => {
    expect(ENGINE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
