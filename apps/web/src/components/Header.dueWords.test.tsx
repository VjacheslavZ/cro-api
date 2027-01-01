import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';

import { HomePage } from '@/features/home/HomePage';
import { VocabularyPage } from '@/features/exercises/VocabularyPage';
import { setUser, type UserProfile } from '@/store/auth.slice';

import { apiClient } from '../api/client';
import { useFinishDictionaryReview } from '../api/dictionary';
import i18n from '../i18n';
import { renderWithProviders } from '../test-utils/renderWithProviders';
import { Header } from './Header';

jest.mock('../api/client', () => ({
  apiClient: { get: jest.fn(), post: jest.fn() },
}));
jest.mock('../lib/auth-client', () => ({
  authClient: { signOut: jest.fn(() => Promise.resolve()) },
}));

const mockedGet = apiClient.get as unknown as jest.Mock;

const mockedPost = apiClient.post as unknown as jest.Mock;

const ANA: UserProfile = {
  id: 'ana',
  email: 'a@b.com',
  name: 'Ana Horvat',
  avatarUrl: null,
  role: 'STUDENT',
  nativeLanguage: 'EN',
  theme: 'SYSTEM',
  xpTotal: 120,
  currentStreak: 7,
};
const IVO: UserProfile = { ...ANA, id: 'ivo', email: 'i@b.com', name: 'Ivo Babić' };

/**
 * Accessible name of a marked control. Browsers and jsdom put a space before the comma, because
 * the visually hidden text is a separate box; screen readers pause there either way.
 */
const markedName = (label: string, text = 'you have words to review') =>
  new RegExp(`^${label} ?, ${text}$`);

const MARKED_EXERCISES = markedName('Exercises');
const MARKED_BURGER = markedName('Open menu');
const MARKED_VOCABULARY = markedName('Vocabulary');

/** Answers the due-count request; its calls are the requests sent so far. */
const dueCountRequest = jest.fn<Promise<number>, []>();

beforeEach(() => {
  dueCountRequest.mockReset();
  mockedGet.mockReset().mockImplementation(async (url: string) => {
    if (url === '/dictionary/review/due-count') {
      return { data: { dueCount: await dueCountRequest() } };
    }
    // The other data of the home page.
    if (url === '/content/topics') return { data: [] };
    if (url === '/dictionary/words') return { data: { items: [], nextCursor: null, total: 0 } };
    throw new Error(`Unexpected request: ${url}`);
  });
});

afterEach(async () => {
  cleanup();
  jest.useRealTimers();
  await i18n.changeLanguage('en');
});

/** Lets promise callbacks and the zero-delay timers TanStack Query notifies with run. */
async function flush() {
  await act(async () => {
    for (let i = 0; i < 3; i += 1) {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    }
  });
}

function renderHeader(user: UserProfile | null = ANA, page: ReactNode = null) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    ...renderWithProviders(
      <>
        <Header />
        {page}
      </>,
      { auth: { loading: false, user } },
      { queryClient, initialEntries: ['/settings'] },
    ),
    /** Makes the known count older than the 5 minutes it stays fresh. */
    age: (dueCount: number) =>
      act(() => {
        queryClient.setQueryData(['dictionary-review-due-count', ANA.id], dueCount, {
          updatedAt: Date.now() - 5 * 60 * 1000 - 1000,
        });
      }),
  };
}

/** Every dot on the page, also in an open menu. */
const dots = () => [...document.querySelectorAll('.bg-streak-foreground')];

/** Shows the path of the current page. */
function CurrentPath() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

const returnToTab = () => act(() => window.dispatchEvent(new Event('visibilitychange')));

const MENUS: [menu: string, burgerOrButton: RegExp, popupRole: string, itemRole: string][] = [
  ['dropdown', /^Exercises/, 'menu', 'menuitem'],
  ['slide-out', /^Open menu/, 'dialog', 'link'],
];

describe('Header marker for words to review', () => {
  it('marks the Exercises button and the burger when words are due', async () => {
    dueCountRequest.mockResolvedValue(3);
    renderHeader();

    const exercises = await screen.findByRole('button', { name: MARKED_EXERCISES });
    const burger = screen.getByRole('button', { name: MARKED_BURGER });

    expect(exercises.closest('nav')).toHaveClass('hidden', 'nav:flex');
    expect(burger).toHaveClass('nav:hidden');
    expect(dots()).toHaveLength(2);
    expect(exercises).toContainElement(dots()[1] as HTMLElement);
    expect(burger).toContainElement(dots()[0] as HTMLElement);
  });

  it.each(MENUS)(
    'marks only Vocabulary in the %s menu and keeps its link',
    async (_menu, trigger, popupRole, itemRole) => {
      const user = userEvent.setup();
      dueCountRequest.mockResolvedValue(1);
      renderHeader(ANA, <CurrentPath />);
      await screen.findByRole('button', { name: MARKED_EXERCISES });

      await user.click(screen.getByRole('button', { name: trigger }));

      const popup = await screen.findByRole(popupRole);
      const marked = within(popup)
        .getAllByRole(itemRole)
        .filter((item) => item.querySelector('.bg-streak-foreground'));
      expect(marked).toHaveLength(1);
      expect(marked[0]).toHaveAccessibleName(MARKED_VOCABULARY);
      expect(marked[0]).toHaveAttribute('href', '/exercises/vocabulary');
      // Nothing else in the popup, such as the "Exercises" heading, has a marker.
      expect(popup.querySelectorAll('.bg-streak-foreground')).toHaveLength(1);
      expect(within(popup).getAllByText(/you have words to review/)).toHaveLength(1);

      await user.click(marked[0] as HTMLElement);
      expect(screen.getByTestId('path')).toHaveTextContent('/exercises/vocabulary');
    },
  );

  it.each(MENUS)(
    'has no marker and keeps the names when nothing is due: %s menu',
    async (_menu, trigger, popupRole, itemRole) => {
      const user = userEvent.setup();
      dueCountRequest.mockResolvedValue(0);
      renderHeader();
      await waitFor(() => expect(dueCountRequest).toHaveBeenCalledTimes(1));
      await flush();

      expect(screen.getByRole('button', { name: 'Exercises' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Open menu' })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: trigger }));
      const popup = await screen.findByRole(popupRole);
      expect(within(popup).getByRole(itemRole, { name: 'Vocabulary' })).toHaveAttribute(
        'href',
        '/exercises/vocabulary',
      );
      expect(dots()).toHaveLength(0);
      expect(screen.queryByText(/words to review/)).not.toBeInTheDocument();
    },
  );

  it('has no marker and sends no request for a guest', async () => {
    dueCountRequest.mockResolvedValue(3);
    renderHeader(null);
    await flush();

    expect(dueCountRequest).not.toHaveBeenCalled();
    expect(dots()).toHaveLength(0);
    expect(screen.queryByText(/words to review/)).not.toBeInTheDocument();

    // The same header asks for the count as soon as there is a student.
    cleanup();
    renderHeader();
    await screen.findByRole('button', { name: MARKED_EXERCISES });
    expect(dueCountRequest).toHaveBeenCalledTimes(1);
  });

  it('has no marker while the first request runs or after it failed, and both menus open', async () => {
    const user = userEvent.setup();
    let failRequest: (error: Error) => void = () => {};
    dueCountRequest.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        failRequest = reject;
      }),
    );
    renderHeader();
    await waitFor(() => expect(dueCountRequest).toHaveBeenCalledTimes(1));

    const expectNoMarkerInMenus = async () => {
      for (const [, trigger, popupRole, itemRole] of MENUS) {
        await user.click(await screen.findByRole('button', { name: trigger }));
        const popup = await screen.findByRole(popupRole);
        expect(within(popup).getByRole(itemRole, { name: 'Vocabulary' })).toBeInTheDocument();
        expect(dots()).toHaveLength(0);
        await user.keyboard('{Escape}');
        await waitFor(() => expect(screen.queryByRole(popupRole)).not.toBeInTheDocument());
      }
    };
    await expectNoMarkerInMenus();

    failRequest(new Error('Network Error'));
    await flush();
    await expectNoMarkerInMenus();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(dueCountRequest).toHaveBeenCalledTimes(1);

    // The next page tries again.
    dueCountRequest.mockResolvedValue(3);
    await user.click(screen.getByRole('link', { name: 'Lessons' }));
    expect(await screen.findByRole('button', { name: MARKED_EXERCISES })).toBeInTheDocument();
  });

  it('keeps the marker while a later refresh runs and after it failed', async () => {
    const user = userEvent.setup();
    dueCountRequest.mockResolvedValueOnce(3);
    const { age } = renderHeader();
    await screen.findByRole('button', { name: MARKED_EXERCISES });
    age(3);

    let failRefresh: (error: Error) => void = () => {};
    dueCountRequest.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        failRefresh = reject;
      }),
    );
    await user.click(screen.getByRole('link', { name: 'Lessons' }));
    await waitFor(() => expect(dueCountRequest).toHaveBeenCalledTimes(2));
    await flush();
    expect(screen.getByRole('button', { name: MARKED_EXERCISES })).toBeInTheDocument();

    failRefresh(new Error('Network Error'));
    await flush();
    expect(screen.getByRole('button', { name: MARKED_EXERCISES })).toBeInTheDocument();

    dueCountRequest.mockResolvedValueOnce(0);
    await user.click(screen.getByRole('link', { name: 'CroGrammar' }));
    expect(await screen.findByRole('button', { name: 'Exercises' })).toBeInTheDocument();
    expect(dueCountRequest).toHaveBeenCalledTimes(3);
  });

  it('navigating and returning to the tab request only a count older than 5 minutes', async () => {
    const user = userEvent.setup();
    dueCountRequest.mockResolvedValueOnce(3);
    const { age } = renderHeader();
    await screen.findByRole('button', { name: MARKED_EXERCISES });

    await user.click(screen.getByRole('link', { name: 'Lessons' }));
    returnToTab();
    await flush();
    expect(dueCountRequest).toHaveBeenCalledTimes(1);

    age(3);
    dueCountRequest.mockResolvedValueOnce(0);
    await user.click(screen.getByRole('link', { name: 'CroGrammar' }));
    await screen.findByRole('button', { name: 'Exercises' });
    expect(dueCountRequest).toHaveBeenCalledTimes(2);

    age(0);
    dueCountRequest.mockResolvedValueOnce(2);
    returnToTab();
    await screen.findByRole('button', { name: MARKED_EXERCISES });
    expect(dueCountRequest).toHaveBeenCalledTimes(3);
  });

  it('an idle header sends no requests', async () => {
    jest.useFakeTimers();
    dueCountRequest.mockResolvedValue(3);
    renderHeader();
    await act(() => jest.advanceTimersByTimeAsync(1000));
    expect(screen.getByRole('button', { name: MARKED_EXERCISES })).toBeInTheDocument();

    await act(() => jest.advanceTimersByTimeAsync(60 * 60 * 1000));
    expect(dueCountRequest).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('link', { name: 'Lessons' }));
    await act(() => jest.advanceTimersByTimeAsync(1000));
    expect(dueCountRequest).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['en', 'Exercises', 'Open menu', 'Vocabulary', 'you have words to review'],
    ['ru', 'Упражнения', 'Открыть меню', 'Словарный запас', 'есть слова для повторения'],
    ['uk', 'Вправи', 'Відкрити меню', 'Лексика', 'є слова для повторення'],
  ])(
    'adds the text to every marked control in %s',
    async (lng, exercises, burger, vocabulary, text) => {
      const user = userEvent.setup();
      await i18n.changeLanguage(lng);
      dueCountRequest.mockResolvedValue(3);
      renderHeader();

      const button = await screen.findByRole('button', { name: markedName(exercises, text) });
      await user.click(button);
      expect(
        await screen.findByRole('menuitem', { name: markedName(vocabulary, text) }),
      ).toBeInTheDocument();
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());

      await user.click(await screen.findByRole('button', { name: markedName(burger, text) }));
      const sheet = await screen.findByRole('dialog');
      expect(
        within(sheet).getByRole('link', { name: markedName(vocabulary, text) }),
      ).toBeInTheDocument();
    },
  );

  it('hides the dot from screen readers and takes it out of the layout', async () => {
    const user = userEvent.setup();
    dueCountRequest.mockResolvedValue(3);
    renderHeader();
    await user.click(await screen.findByRole('button', { name: MARKED_EXERCISES }));
    await screen.findByRole('menuitem', { name: MARKED_VOCABULARY });

    expect(dots()).toHaveLength(3);
    dots().forEach((dot) => {
      expect(dot).toHaveAttribute('aria-hidden', 'true');
      expect(dot).toHaveClass('absolute', 'bg-streak-foreground');
      expect(dot).toBeEmptyDOMElement();
      expect(dot.parentElement).toHaveClass('relative');
    });
  });
});

describe('Header marker together with the pages', () => {
  /** Number in the "Revision" card of the open page, if it shows one. */
  const pageCount = () => document.querySelector('[data-slot="badge"]')?.textContent;

  async function expectHeaderAndPageToShow(dueCount: number) {
    if (dueCount > 0) {
      await screen.findByRole('button', { name: MARKED_EXERCISES });
      expect(pageCount()).toBe(String(dueCount));
    } else {
      await screen.findByRole('button', { name: 'Exercises' });
      expect(pageCount()).toBeUndefined();
      expect(dots()).toHaveLength(0);
    }
  }

  it.each([
    ['Vocabulary', 41, 0, <VocabularyPage key="page" />],
    ['Vocabulary', 0, 41, <VocabularyPage key="page" />],
    ['home', 41, 0, <HomePage key="page" />],
    ['home', 0, 41, <HomePage key="page" />],
  ])(
    'the header and the %s page send one due-count request and agree: %i, then %i',
    async (_page, first, second, page) => {
      dueCountRequest.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
      const { age } = renderHeader(ANA, page);
      await waitFor(() => expect(dueCountRequest).toHaveBeenCalledTimes(1));
      await flush();
      await expectHeaderAndPageToShow(first);

      age(first);
      returnToTab();
      await waitFor(() => expect(dueCountRequest).toHaveBeenCalledTimes(2));
      await flush();
      await expectHeaderAndPageToShow(second);
      expect(dueCountRequest).toHaveBeenCalledTimes(2);
    },
  );

  it.each([
    ['Vocabulary', <VocabularyPage key="page" />],
    ['home', <HomePage key="page" />],
  ])(
    'the marker and the %s page never show the count of the previous student',
    async (_p, page) => {
      const user = userEvent.setup();
      const answers: ((dueCount: number) => void)[] = [];
      dueCountRequest.mockImplementation(
        () =>
          new Promise((resolve) => {
            answers.push(resolve);
          }),
      );
      const { age, store } = renderHeader(ANA, page);
      await waitFor(() => expect(answers).toHaveLength(1));
      answers[0](41);
      await screen.findByRole('button', { name: MARKED_EXERCISES });
      expect(pageCount()).toBe('41');

      // Ana logs out while a refresh of her count is still running.
      age(41);
      returnToTab();
      await waitFor(() => expect(answers).toHaveLength(2));
      await user.click(screen.getByRole('button', { name: ANA.name }));
      await user.click(await screen.findByRole('menuitem', { name: 'Log out' }));
      await waitFor(() => expect(store.getState().auth.user).toBeNull());
      expect(pageCount()).toBeUndefined();

      act(() => {
        store.dispatch(setUser(IVO));
      });
      expect(pageCount()).toBeUndefined();
      expect(dots()).toHaveLength(0);
      await waitFor(() => expect(answers).toHaveLength(3));

      answers[1](42);
      await flush();
      expect(pageCount()).toBeUndefined();
      expect(dots()).toHaveLength(0);

      answers[2](5);
      await screen.findByRole('button', { name: MARKED_EXERCISES });
      expect(pageCount()).toBe('5');
    },
  );

  it('a finished review removes the marker, and keeps it if words are left', async () => {
    function ReviewEnd() {
      const { mutate } = useFinishDictionaryReview();
      return (
        <button type="button" onClick={() => mutate({ sessionId: 's1', answers: [] })}>
          Finish review
        </button>
      );
    }
    const user = userEvent.setup();
    mockedPost.mockResolvedValue({ data: {} });
    dueCountRequest.mockResolvedValueOnce(3).mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    renderHeader(ANA, <ReviewEnd />);
    await screen.findByRole('button', { name: MARKED_EXERCISES });

    await user.click(screen.getByRole('button', { name: 'Finish review' }));
    await waitFor(() => expect(dueCountRequest).toHaveBeenCalledTimes(2));
    await flush();
    expect(screen.getByRole('button', { name: MARKED_EXERCISES })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Finish review' }));
    expect(await screen.findByRole('button', { name: 'Exercises' })).toBeInTheDocument();
    expect(dots()).toHaveLength(0);
    expect(dueCountRequest).toHaveBeenCalledTimes(3);
  });
});
