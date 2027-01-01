import { render, screen } from '@testing-library/react';

import { ExerciseSearchField } from './ExerciseSearchField';

describe('ExerciseSearchField', () => {
  it('the search field has an accessible name', () => {
    render(<ExerciseSearchField value="" onChange={jest.fn()} placeholder="Search by name…" />);

    expect(screen.getByRole('textbox', { name: 'Search by name…' })).toBeInTheDocument();
  });
});
