import { getHintInput, isAnswerAccepted, splitAnswerVariants } from './content-utils';

describe('splitAnswerVariants', () => {
  it('splits on comma, semicolon and slash and trims each variant', () => {
    expect(splitAnswerVariants('в настоящее время, сейчас')).toEqual([
      'в настоящее время',
      'сейчас',
    ]);
    expect(splitAnswerVariants('сейчас; теперь')).toEqual(['сейчас', 'теперь']);
    expect(splitAnswerVariants(' сейчас / теперь ')).toEqual(['сейчас', 'теперь']);
  });

  it('drops empty variants and keeps a single-variant string whole', () => {
    expect(splitAnswerVariants('сейчас, , теперь')).toEqual(['сейчас', 'теперь']);
    expect(splitAnswerVariants('сейчас,')).toEqual(['сейчас']);
    expect(splitAnswerVariants('дом')).toEqual(['дом']);
    expect(splitAnswerVariants('(разг.) сейчас')).toEqual(['(разг.) сейчас']);
  });
});

describe('isAnswerAccepted', () => {
  it('accepts any one variant ignoring case and surrounding spaces when variants are enabled', () => {
    expect(isAnswerAccepted('  СЕЙЧАС ', 'в настоящее время, сейчас', true)).toBe(true);
    expect(isAnswerAccepted('в настоящее время', 'в настоящее время, сейчас', true)).toBe(true);
    expect(isAnswerAccepted('теперь', 'сейчас; теперь', true)).toBe(true);
    expect(isAnswerAccepted('теперь', 'сейчас/теперь', true)).toBe(true);
    expect(isAnswerAccepted('Trenutno', 'sada, trenutno', true)).toBe(true);
  });

  it('accepts the whole original string', () => {
    expect(
      isAnswerAccepted('  В НАСТОЯЩЕЕ ВРЕМЯ, СЕЙЧАС  ', 'в настоящее время, сейчас', true),
    ).toBe(true);
    expect(isAnswerAccepted('в настоящее время, сейчас', 'в настоящее время, сейчас', false)).toBe(
      true,
    );
  });

  it('rejects a partial variant, a reordered combination and an empty input', () => {
    expect(isAnswerAccepted('сейч', 'в настоящее время, сейчас', true)).toBe(false);
    expect(isAnswerAccepted('теперь сейчас', 'сейчас, , теперь', true)).toBe(false);
    expect(isAnswerAccepted('', 'сейчас, , теперь', true)).toBe(false);
    expect(isAnswerAccepted('   ', 'сейчас, , теперь', true)).toBe(false);
  });

  it('requires the whole string when variants are disabled', () => {
    expect(isAnswerAccepted('sam', 'sam, si', false)).toBe(false);
    expect(isAnswerAccepted('sam, si', 'sam, si', false)).toBe(true);
  });
});

describe('getHintInput', () => {
  const variants = ['в настоящее время', 'сейчас'];

  it('extends the variant with the longest matching prefix', () => {
    expect(getHintInput('се', variants)).toBe('сей');
    expect(getHintInput('СЕ', variants)).toBe('сей');
  });

  it('falls back to the first variant when nothing matches', () => {
    expect(getHintInput('', variants)).toBe('в');
    expect(getHintInput('х', variants)).toBe('в');
  });

  it('prefers the earlier variant on equal prefix length', () => {
    expect(getHintInput('со', ['сок', 'сон'])).toBe('сок');
  });

  it('returns null when the target is fully typed', () => {
    expect(getHintInput('сейчас', ['сейчас'])).toBeNull();
  });
});
