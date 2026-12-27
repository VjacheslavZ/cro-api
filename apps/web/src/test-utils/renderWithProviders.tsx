import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider } from 'react-redux';
import { MemoryRouter, type InitialEntry } from 'react-router-dom';

import { authReducer } from '../store/auth.slice';
import { preferencesReducer } from '../store/preferences.slice';
import type { RootState } from '../store';
import '../i18n';

export function renderWithProviders(
  ui: ReactElement,
  preloadedState?: Partial<RootState>,
  options?: { initialEntries?: InitialEntry[]; queryClient?: QueryClient },
) {
  const store = configureStore({
    reducer: {
      auth: authReducer,
      preferences: preferencesReducer,
    },
    preloadedState: preloadedState as RootState | undefined,
  });

  const queryClient =
    options?.queryClient ??
    new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

  return {
    store,
    queryClient,
    ...render(
      <Provider store={store}>
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={options?.initialEntries}>{ui}</MemoryRouter>
        </QueryClientProvider>
      </Provider>,
    ),
  };
}
