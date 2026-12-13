/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';

import { applyDocumentDirection, directionForLanguage } from '@/renderer/services/i18n/direction';

describe('directionForLanguage', () => {
  it('reports ltr for every shipped language', () => {
    for (const lang of ['en-US', 'zh-CN']) {
      expect(directionForLanguage(lang)).toBe('ltr');
    }
  });

  it('defaults to ltr for missing or unknown input', () => {
    expect(directionForLanguage(undefined)).toBe('ltr');
    expect(directionForLanguage(null)).toBe('ltr');
    expect(directionForLanguage('fa-IR')).toBe('ltr');
  });
});

describe('applyDocumentDirection', () => {
  it('sets lang and keeps dir ltr for Simplified Chinese', () => {
    applyDocumentDirection('zh-CN');
    expect(document.documentElement.dir).toBe('ltr');
    expect(document.documentElement.lang).toBe('zh-CN');
  });

  it('switches lang when the language changes', () => {
    applyDocumentDirection('zh-CN');
    applyDocumentDirection('en-US');
    expect(document.documentElement.dir).toBe('ltr');
    expect(document.documentElement.lang).toBe('en-US');
  });
});
