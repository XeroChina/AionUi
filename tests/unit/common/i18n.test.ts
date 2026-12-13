/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from 'vitest';
import { normalizeLanguageCode, DEFAULT_LANGUAGE } from '@/common/config/i18n';

describe('i18n', () => {
  describe('normalizeLanguageCode', () => {
    it('passes through exact supported tags', () => {
      expect(normalizeLanguageCode('en-US')).toBe('en-US');
      expect(normalizeLanguageCode('zh-CN')).toBe('zh-CN');
    });

    it('normalizes underscores to hyphens', () => {
      expect(normalizeLanguageCode('zh_CN')).toBe('zh-CN');
      expect(normalizeLanguageCode('en_US')).toBe('en-US');
    });

    it('resolves any zh variant to zh-CN (no Traditional Chinese support)', () => {
      expect(normalizeLanguageCode('zh')).toBe('zh-CN');
      expect(normalizeLanguageCode('zh-HK')).toBe('zh-CN');
      expect(normalizeLanguageCode('zh-MO')).toBe('zh-CN');
      expect(normalizeLanguageCode('zh-Hant')).toBe('zh-CN');
      expect(normalizeLanguageCode('zh-Hant-HK')).toBe('zh-CN');
      expect(normalizeLanguageCode('zh-TW')).toBe('zh-CN');
    });

    it('falls back to en-US for removed and unsupported languages', () => {
      expect(normalizeLanguageCode('ja')).toBe('en-US');
      expect(normalizeLanguageCode('de-DE')).toBe('en-US');
      expect(normalizeLanguageCode('fr')).toBe('en-US');
      expect(normalizeLanguageCode('fa')).toBe('en-US');
      expect(normalizeLanguageCode('it')).toBe(DEFAULT_LANGUAGE);
      expect(normalizeLanguageCode('')).toBe(DEFAULT_LANGUAGE);
    });
  });
});
