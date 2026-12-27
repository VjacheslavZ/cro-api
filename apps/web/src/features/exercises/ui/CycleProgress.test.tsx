import { render, screen } from '@testing-library/react';

import i18n from '@/i18n';

import { CycleProgress } from './CycleProgress';

describe('CycleProgress', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows the percent, the count and a progressbar with the percent as its value', async () => {
    await i18n.changeLanguage('en');

    render(<CycleProgress done={50} total={100} percent={50} label="Progress: Flashcards" />);

    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('50 / 100')).toBeInTheDocument();
    const bar = screen.getByRole('progressbar', { name: 'Progress: Flashcards' });
    expect(bar).toHaveAttribute('aria-valuenow', '50');
    expect(bar).toHaveAttribute('aria-valuetext', '50%, 50 of 100 done');
  });

  it('shows 0% and 0 / N for an unstarted cycle', async () => {
    await i18n.changeLanguage('en');

    render(<CycleProgress done={0} total={40} percent={0} label="Progress" />);

    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(screen.getByText('0 / 40')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Progress' })).toHaveAttribute(
      'aria-valuenow',
      '0',
    );
  });

  it.each(['ru', 'uk'])('renders translated strings in %s, not keys', async (lng) => {
    await i18n.changeLanguage(lng);

    render(<CycleProgress done={3} total={10} percent={30} label="label" />);

    const bar = screen.getByRole('progressbar', { name: 'label' });
    const valueText = bar.getAttribute('aria-valuetext') ?? '';
    expect(valueText).not.toContain('exercises.cycleProgress');
    expect(valueText).toContain('30');
    expect(valueText).toContain('10');
    expect(valueText).toBe(
      i18n
        .getResource(lng, 'translation', 'exercises.cycleProgress.valueText')
        .replace('{{percent}}', '30')
        .replace('{{done}}', '3')
        .replace('{{total}}', '10'),
    );
    expect(screen.getByText('30%')).toBeInTheDocument();
    expect(screen.getByText('3 / 10')).toBeInTheDocument();
  });
});
