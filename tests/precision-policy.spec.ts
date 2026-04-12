import { describe, it, expect } from 'vitest';

import { PrecisionPolicy } from '../src/precision/precision-policy';

describe('PrecisionPolicy', () => {
  describe('with promotion disabled (default)', () => {
    const policy = new PrecisionPolicy(false);

    it('should return same precision when modes match', () => {
      const result = policy.getResultPrecision('STANDARD', 'STANDARD');
      expect(result).toBe('STANDARD');
    });

    it('should return null when modes differ', () => {
      const result = policy.getResultPrecision('STANDARD', 'DECIMAL');
      expect(result).toBeNull();
    });

    it('should validate same precision assignment', () => {
      expect(policy.validateAssignment('STANDARD', 'STANDARD')).toBe(true);
      expect(policy.validateAssignment('DECIMAL', 'DECIMAL')).toBe(true);
    });

    it('should reject different precision assignment', () => {
      expect(policy.validateAssignment('STANDARD', 'DECIMAL')).toBe(false);
      expect(policy.validateAssignment('DECIMAL', 'SCIENTIFIC')).toBe(false);
    });
  });

  describe('with promotion enabled', () => {
    const policy = new PrecisionPolicy(true);

    it('should return same precision when modes match', () => {
      expect(policy.getResultPrecision('STANDARD', 'STANDARD')).toBe('STANDARD');
    });

    it('should promote STANDARD + DECIMAL to DECIMAL', () => {
      const result = policy.getResultPrecision('STANDARD', 'DECIMAL');
      expect(result).toBe('DECIMAL');
    });

    it('should promote STANDARD + SCIENTIFIC to SCIENTIFIC', () => {
      const result = policy.getResultPrecision('STANDARD', 'SCIENTIFIC');
      expect(result).toBe('SCIENTIFIC');
    });

    it('should promote DECIMAL + SCIENTIFIC to SCIENTIFIC', () => {
      const result = policy.getResultPrecision('DECIMAL', 'SCIENTIFIC');
      expect(result).toBe('SCIENTIFIC');
    });

    it('should validate same precision', () => {
      expect(policy.validateAssignment('STANDARD', 'STANDARD')).toBe(true);
    });

    it('should allow assigning lower precision to higher', () => {
      expect(policy.validateAssignment('DECIMAL', 'STANDARD')).toBe(true);
      expect(policy.validateAssignment('SCIENTIFIC', 'STANDARD')).toBe(true);
      expect(policy.validateAssignment('SCIENTIFIC', 'DECIMAL')).toBe(true);
    });

    it('should reject assigning higher precision to lower', () => {
      expect(policy.validateAssignment('STANDARD', 'DECIMAL')).toBe(false);
      expect(policy.validateAssignment('STANDARD', 'SCIENTIFIC')).toBe(false);
      expect(policy.validateAssignment('DECIMAL', 'SCIENTIFIC')).toBe(false);
    });
  });

  describe('promotion order', () => {
    const policy = new PrecisionPolicy(true);

    it('should follow STANDARD < DECIMAL < SCIENTIFIC', () => {
      const stdDecimal = policy.getResultPrecision('STANDARD', 'DECIMAL');
      const decimalSci = policy.getResultPrecision('DECIMAL', 'SCIENTIFIC');
      const stdSci = policy.getResultPrecision('STANDARD', 'SCIENTIFIC');

      expect(stdDecimal).toBe('DECIMAL');
      expect(decimalSci).toBe('SCIENTIFIC');
      expect(stdSci).toBe('SCIENTIFIC');
    });
  });

  describe('default precision', () => {
    it('should return STANDARD as default', () => {
      const policy = new PrecisionPolicy();
      expect(policy.getDefaultPrecision()).toBe('STANDARD');
    });
  });
});
