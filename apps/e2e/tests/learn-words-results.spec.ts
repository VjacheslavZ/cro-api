import { test, expect, type Locator } from '@playwright/test';

import { registerStudentAndSelectLanguage } from './helpers';

const VIEWPORT = { width: 320, height: 640 };

/** The longest texts the API accepts (see AddWordDto): with spaces, or without any. */
function longText(index: number, length: number) {
  const chunk = index % 2 === 0 ? 'najdugačkija riječ ' : 'prijestolonasljednikovica';
  return `${index} ${chunk.repeat(length)}`.slice(0, length).trim();
}

/** Every fourth word is learned, the others are in progress. */
const WORDS = Array.from({ length: 20 }, (_, i) => ({
  wordId: `word-${i}`,
  wordHr: longText(i, 100),
  translation: longText(i, 200),
  progressPercent: i % 4 === 0 ? 100 : 25 * (i % 4),
  isLearned: i % 4 === 0,
}));

async function expectInsideViewportWidth(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(0);
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(VIEWPORT.width);
}

/**
 * Layout of the Learn Words results page with 20 long words on a narrow screen. Jest cannot
 * check it, because jsdom has no layout.
 *
 * Practising 20 words through four exercises would take minutes, so the results state is put
 * into the browser history directly. React Router keeps `location.state` under the internal key
 * `usr` of `history.state`. If an update renames it, this page redirects to the setup page and
 * the test fails on the heading below.
 */
test('Learn Words results show 20 long words at 320 px without horizontal scrolling', async ({
  page,
}) => {
  await registerStudentAndSelectLanguage(page);
  await page.setViewportSize(VIEWPORT);

  const state = {
    allResults: [
      {
        sessionId: 'session',
        correctAnswers: 40,
        totalQuestions: 80,
        xpEarned: 400,
        newXpTotal: 400,
        currentStreak: 1,
        longestStreak: 1,
        wordProgress: WORDS,
      },
    ],
    wordIds: WORDS.map((word) => word.wordId),
  };
  await page.evaluate((usr) => {
    window.history.replaceState(
      { usr, key: 'e2e', idx: 0 },
      '',
      '/exercises/vocabulary/learn/results',
    );
  }, state);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Learning Session Complete!' })).toBeVisible({
    timeout: 15_000,
  });

  const learned = page.getByRole('region', { name: 'Learned' });
  const inProgress = page.getByRole('region', { name: 'In progress' });
  await expect(learned.getByRole('listitem')).toHaveCount(5);
  await expect(inProgress.getByRole('listitem')).toHaveCount(15);

  const widths = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    visible: document.documentElement.clientWidth,
  }));
  expect(widths.content).toBeLessThanOrEqual(widths.visible);

  for (const item of await learned.getByRole('listitem').all()) {
    await expectInsideViewportWidth(item.getByText('Learned', { exact: true }));
  }
  for (const item of await inProgress.getByRole('listitem').all()) {
    await expectInsideViewportWidth(item.getByRole('progressbar'));
    await expectInsideViewportWidth(item.getByText(/^\d+%$/));
  }

  const lastWord = inProgress.getByText(WORDS[19].wordHr, { exact: true });
  await expect(lastWord).not.toBeInViewport();
  await lastWord.scrollIntoViewIfNeeded();
  await expect(lastWord).toBeInViewport();
  // The page itself has scrolled, not an inner area
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});
