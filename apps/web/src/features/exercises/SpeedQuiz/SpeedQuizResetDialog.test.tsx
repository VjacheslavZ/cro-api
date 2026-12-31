import { useState } from 'react';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { apiClient } from '@/api/client';
import i18n from '@/i18n';
import en from '@/i18n/locales/en.json';
import ru from '@/i18n/locales/ru.json';
import uk from '@/i18n/locales/uk.json';

import { renderWithProviders } from '../../../test-utils/renderWithProviders';
import { SpeedQuizResetDialog } from './SpeedQuizResetDialog';

jest.mock('@/api/client', () => ({
  apiClient: { post: jest.fn() },
}));

const mockedApiClient = apiClient as unknown as { post: jest.Mock };

const RESET_URL = '/dictionary/practice/speed-quiz/cycle-reset';

function renderDialog() {
  const onReset = jest.fn();
  const onClose = jest.fn();
  renderWithProviders(<SpeedQuizResetDialog open onReset={onReset} onClose={onClose} />);
  return { onReset, onClose, user: userEvent.setup() };
}

const confirmButton = () => screen.getByRole('button', { name: 'Reset & Start Again' });
const backButton = () => screen.getByRole('button', { name: 'Back' });

describe('SpeedQuizResetDialog', () => {
  beforeEach(() => {
    mockedApiClient.post.mockReset().mockResolvedValue({ data: '' });
  });

  afterEach(async () => {
    // Unmount first: a frame that Base UI has already scheduled still calls the stub.
    cleanup();
    // jsdom does not implement it
    delete (Element.prototype as Partial<Element>).getAnimations;
    await act(async () => {
      await i18n.changeLanguage('en');
    });
  });

  it('is an alert dialog with a title and a description, and takes the focus', async () => {
    renderDialog();

    const dialog = screen.getByRole('alertdialog', { name: 'All learned words passed' });
    expect(dialog).toHaveAccessibleDescription(en.exercises.speedQuiz.cycleExhausted);
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
  });

  it('sends one reset request on confirm and then reports the reset', async () => {
    const { onReset, onClose, user } = renderDialog();

    await user.click(confirmButton());

    await waitFor(() => expect(onReset).toHaveBeenCalledTimes(1));
    expect(mockedApiClient.post.mock.calls).toEqual([[RESET_URL]]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    [
      'the back button',
      async (user: ReturnType<typeof userEvent.setup>) => user.click(backButton()),
    ],
    ['Escape', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
  ])('closes without a reset on %s', async (_label, close) => {
    const { onReset, onClose, user } = renderDialog();

    await close(user);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onReset).not.toHaveBeenCalled();
    expect(mockedApiClient.post).not.toHaveBeenCalled();
  });

  it('ignores back, Escape and a second confirm while the reset is running', async () => {
    let finishReset = () => {};
    mockedApiClient.post.mockReturnValue(
      new Promise((resolve) => {
        finishReset = () => resolve({ data: '' });
      }),
    );
    const { onReset, onClose, user } = renderDialog();

    await user.click(confirmButton());
    await user.click(backButton());
    await user.keyboard('{Escape}');
    await user.click(confirmButton());

    expect(onClose).not.toHaveBeenCalled();
    expect(mockedApiClient.post).toHaveBeenCalledTimes(1);

    await act(async () => finishReset());
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('cannot be confirmed again while it closes, but can after it is reopened', async () => {
    // Keeps the closing dialog mounted, as its close animation does in a browser.
    Element.prototype.getAnimations = () => [
      { finished: new Promise<Animation>(() => {}) } as Animation,
    ];
    let setOpen = (_open: boolean) => {};
    function Parent() {
      const [open, setOpenState] = useState(true);
      setOpen = setOpenState;
      return (
        <SpeedQuizResetDialog open={open} onReset={() => setOpenState(false)} onClose={jest.fn()} />
      );
    }
    renderWithProviders(<Parent />);
    const user = userEvent.setup();
    const dialog = screen.getByRole('alertdialog');

    await user.click(confirmButton());
    await waitFor(() => expect(dialog).toHaveAttribute('data-closed'));
    await act(async () => {});
    expect(confirmButton()).toBeDisabled();

    act(() => setOpen(true));
    await user.click(confirmButton());
    await waitFor(() => expect(mockedApiClient.post).toHaveBeenCalledTimes(2));
  });

  it('shows an error when the reset fails and allows another try', async () => {
    mockedApiClient.post.mockRejectedValueOnce(new Error('Network Error'));
    const { onReset, onClose, user } = renderDialog();

    await user.click(confirmButton());

    const dialog = screen.getByRole('alertdialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(en.common.error);
    expect(onReset).not.toHaveBeenCalled();

    await user.click(confirmButton());

    await waitFor(() => expect(onReset).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('forgets the error when it is closed', async () => {
    mockedApiClient.post.mockRejectedValueOnce(new Error('Network Error'));
    const { user } = renderDialog();
    await user.click(confirmButton());
    await screen.findByRole('alert');

    // The test keeps `open` set, so the dialog stays visible after onClose.
    await user.click(backButton());

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it.each([
    ['en', en],
    ['ru', ru],
    ['uk', uk],
  ])('is fully translated in %s, including the error', async (lng, locale) => {
    await act(async () => {
      await i18n.changeLanguage(lng);
    });
    mockedApiClient.post.mockRejectedValueOnce(new Error('Network Error'));
    const { user } = renderDialog();
    const { speedQuiz, cycle } = locale.exercises;

    const dialog = screen.getByRole('alertdialog', { name: speedQuiz.cycleExhaustedTitle });
    expect(dialog).toHaveAccessibleDescription(speedQuiz.cycleExhausted);
    expect(screen.getByRole('button', { name: cycle.back })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: cycle.resetAndStart }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(locale.common.error);
  });
});
