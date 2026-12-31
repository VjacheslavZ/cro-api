import { cleanup, render, screen, within } from '@testing-library/react';
import type { PracticeWordProgress } from '@cro/shared';

import i18n from '../../../i18n';
import { SessionWordGroups } from './SessionWordGroups';

function word(
  wordHr: string,
  progressPercent: number,
  isLearned = progressPercent === 100,
): PracticeWordProgress {
  return {
    wordId: `id-${wordHr}`,
    wordHr,
    translation: `${wordHr} translation`,
    progressPercent,
    isLearned,
  };
}

const headings = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

/** The list items of the group with this heading. */
function groupItems(name: string) {
  const list = within(screen.getByRole('region', { name })).getByRole('list');
  return within(list).getAllByRole('listitem');
}

describe('SessionWordGroups', () => {
  beforeAll(() => i18n.changeLanguage('en'));

  it('shows learned words with a badge, then words in progress with one bar and one number', () => {
    render(
      <SessionWordGroups
        words={[word('voda', 50), word('kruh', 100), word('kava', 0), word('mlijeko', 100)]}
      />,
    );

    expect(headings()).toEqual(['Learned', 'In progress']);

    const learned = groupItems('Learned');
    expect(learned).toHaveLength(2);
    ['kruh', 'mlijeko'].forEach((wordHr, i) => {
      expect(within(learned[i]).getByText(wordHr)).toBeInTheDocument();
      expect(within(learned[i]).getByText(`${wordHr} translation`)).toBeInTheDocument();
      expect(within(learned[i]).getByText('Learned')).toBeInTheDocument();
      expect(within(learned[i]).queryByRole('progressbar')).not.toBeInTheDocument();
      expect(learned[i]).not.toHaveTextContent('%');
    });

    const inProgress = groupItems('In progress');
    expect(inProgress).toHaveLength(2);
    [
      ['voda', '50%'],
      ['kava', '0%'],
    ].forEach(([wordHr, percent], i) => {
      expect(within(inProgress[i]).getByText(wordHr)).toBeInTheDocument();
      expect(within(inProgress[i]).getByText(`${wordHr} translation`)).toBeInTheDocument();
      expect(within(inProgress[i]).getAllByRole('progressbar')).toHaveLength(1);
      expect(within(inProgress[i]).getAllByText(/%/)).toHaveLength(1);
      expect(within(inProgress[i]).getByText(percent)).toBeInTheDocument();
      expect(within(inProgress[i]).queryByText('Learned')).not.toBeInTheDocument();
    });

    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('keeps a word that only rounds to 100% in progress', () => {
    render(<SessionWordGroups words={[word('voda', 100, false)]} />);

    expect(headings()).toEqual(['In progress']);
    const [item] = groupItems('In progress');
    expect(within(item).getByText('100%')).toBeInTheDocument();
    expect(within(item).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    expect(screen.queryByText('Learned')).not.toBeInTheDocument();
  });

  it.each([
    ['Learned', [word('voda', 100), word('kruh', 100)]],
    ['In progress', [word('voda', 0), word('kruh', 75)]],
  ])('shows only the "%s" group when it has all the words', (name, words) => {
    render(<SessionWordGroups words={words} />);

    expect(headings()).toEqual([name]);
    expect(screen.getAllByRole('list')).toHaveLength(1);
    expect(groupItems(name)).toHaveLength(2);
  });

  // jsdom has no layout: this covers the markup and classes only, the real layout at 320 px is
  // checked by apps/e2e/tests/learn-words-results.spec.ts
  it('lists 20 long words with wrapping text and never hides a bar or percent', () => {
    const words = Array.from({ length: 20 }, (_, i) => word(`${'dugačka'.repeat(14)}${i}`, 25));
    render(<SessionWordGroups words={words} />);

    expect(screen.getAllByRole('listitem')).toHaveLength(20);
    for (const { wordHr, translation } of words) {
      for (const text of [wordHr, translation]) {
        const element = screen.getByText(text);
        expect(element.closest('.wrap-anywhere')).not.toBeNull();
        expect(element.closest('.truncate')).toBeNull();
      }
    }
    const bars = screen.getAllByRole('progressbar');
    expect(bars).toHaveLength(20);
    const percents = screen.getAllByText('25%');
    expect(percents).toHaveLength(20);
    for (const shown of [...bars, ...percents]) {
      for (let node: Element | null = shown; node; node = node.parentElement) {
        expect(node.getAttribute('class') ?? '').not.toMatch(/(^|[\s:])(hidden|invisible)(\s|$)/);
      }
    }
  });

  describe('accessibility and languages', () => {
    afterEach(async () => {
      cleanup();
      await i18n.changeLanguage('en');
    });

    it.each([
      ['en', 'Learned', 'In progress', 'Progress: voda'],
      ['ru', 'Изучено', 'В процессе изучения', 'Прогресс: voda'],
      ['uk', 'Вивчено', 'У процесі вивчення', 'Прогрес: voda'],
    ])('names the groups and bars in %s', async (lng, learned, inProgress, barName) => {
      await i18n.changeLanguage(lng);
      render(<SessionWordGroups words={[word('voda', 75), word('kruh', 100)]} />);

      expect(headings()).toEqual([learned, inProgress]);
      const lists = screen.getAllByRole('list');
      expect(lists).toHaveLength(2);
      // Safari needs the explicit role; jsdom would find the lists without it
      lists.forEach((list) => expect(list).toHaveAttribute('role', 'list'));
      expect(within(groupItems(learned)[0]).getByText(learned)).toBeInTheDocument();

      const [item] = groupItems(inProgress);
      const bar = within(item).getByRole('progressbar', { name: barName });
      expect(bar).toHaveAttribute('aria-valuenow', '75');
      expect(bar).toHaveAttribute('aria-valuetext', '75%');
      expect(within(item).getByText('75%')).toBeInTheDocument();
    });
  });
});
