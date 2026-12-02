import { describe, expect, it } from 'vitest';
import { badgeText } from './chatResponder';

describe('badgeText', () => {
  it('is AI for a blank name', () => expect(badgeText('  ')).toBe('AI'));
  it('takes the first two letters of one word', () => expect(badgeText('Barista')).toBe('Ba'));
  it('takes the first letter of the first two words', () => expect(badgeText('Coffee  Bot Three')).toBe('CB'));
  it('keeps an emoji whole', () => expect(badgeText('☕️ Joe')).toBe('☕J'));
  it('keeps a surrogate-pair emoji whole', () => expect(badgeText('🫘')).toBe('🫘'));
});
