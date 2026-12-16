/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Document language/direction handling.
 *
 * AionUi ships only Simplified Chinese and English — both left-to-right — so
 * the document direction is always `ltr`; there is no right-to-left layout to
 * apply. Setting `lang` still matters: it drives spell-check, CJK glyph
 * selection and assistive technology.
 *
 * Content that is inherently left-to-right — code blocks, terminal output,
 * file paths — opts out locally with `dir="ltr"` on its container.
 */

import { normalizeLanguageCode } from '@/common/config/i18n';

export type LayoutDirection = 'ltr';

/** Resolve the document direction for the given app language. */
export function directionForLanguage(_language: string | undefined | null): LayoutDirection {
  return 'ltr';
}

/**
 * Apply the language tag (and direction) to <html>.
 */
export function applyDocumentDirection(language: string | undefined | null): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dir = 'ltr';
  if (language) {
    document.documentElement.lang = normalizeLanguageCode(language);
  }
}
