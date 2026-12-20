// Regression tests for the AuthProvider startup gate.
//
// The provider must always release `loading`, because every route is hidden
// behind a full-screen spinner until it does and nothing re-runs the effect.

import React from 'react';
import { Text } from 'react-native';
import { render, screen, waitFor } from '@testing-library/react-native';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthRetryableFetchError } from '@supabase/supabase-js';

jest.mock('expo-linking', () => ({
  getInitialURL: jest.fn(() => Promise.resolve(null)),
  addEventListener: jest.fn(() => ({ remove: jest.fn() })),
}));

const authMock = supabase.auth as unknown as {
  getSession: jest.Mock;
  onAuthStateChange: jest.Mock;
};
const fromMock = supabase.from as unknown as jest.Mock;

const SESSION = {
  user: { id: 'user-1', email: 'parent@example.com' },
};

function Probe() {
  const { loading, user } = useAuth();
  return <Text>{loading ? 'loading' : `ready:${user?.role ?? 'anonymous'}`}</Text>;
}

const renderProvider = () =>
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );

/**
 * supabase-js resolves the access token for every PostgREST request through
 * `getSession()`, which waits on the same `initialize()` promise that emits the
 * first auth state change. This gate reproduces that: queries and `getSession`
 * cannot settle until the auth state change callback has returned.
 */
function createInitializeGate() {
  let settled = false;
  let waiters: Array<() => void> = [];

  return {
    wait: () =>
      settled
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            waiters.push(resolve);
          }),
    release: () => {
      settled = true;
      waiters.forEach((resolve) => resolve());
      waiters = [];
    },
  };
}

function mockProfileQueries(gate: { wait: () => Promise<void> }) {
  fromMock.mockImplementation((table: string) => {
    const rows: Record<string, unknown> = {
      profiles: { id: 'user-1', role: 'admin', display_name: 'Parent', family_id: 'family-1' },
      families: { id: 'family-1', name: 'Test Family' },
    };

    const chain = {
      select: () => chain,
      eq: () => chain,
      single: async () => {
        await gate.wait();
        return { data: rows[table] ?? null, error: null };
      },
    };

    return chain;
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  authMock.onAuthStateChange.mockImplementation(() => ({
    data: { subscription: { unsubscribe: jest.fn() } },
  }));
});

describe('AuthProvider startup gate', () => {
  it('releases loading when there is no stored session', async () => {
    authMock.getSession.mockResolvedValue({ data: { session: null } });

    renderProvider();

    await waitFor(() => expect(screen.getByText('ready:anonymous')).toBeTruthy());
  });

  it('does not deadlock when an auth state change arrives during startup', async () => {
    const gate = createInitializeGate();
    mockProfileQueries(gate);

    authMock.getSession.mockImplementation(async () => {
      await gate.wait();
      return { data: { session: SESSION } };
    });

    // Emit the state change while startup is still pending, and only release
    // the gate once the callback has returned. A callback that awaits a
    // Supabase query here can never complete.
    authMock.onAuthStateChange.mockImplementation((callback: Function) => {
      void (async () => {
        await callback('SIGNED_IN', SESSION);
        gate.release();
      })();

      return { data: { subscription: { unsubscribe: jest.fn() } } };
    });

    renderProvider();

    await waitFor(() => expect(screen.getByText('ready:admin')).toBeTruthy());
  });

  it('releases loading when the session lookup fails', async () => {
    authMock.getSession.mockRejectedValue(new Error('network unreachable'));
    jest.spyOn(console, 'error').mockImplementation(() => {});

    renderProvider();

    await waitFor(() => expect(screen.getByText('ready:anonymous')).toBeTruthy());
  });
});

describe('AuthProvider returning-user restore', () => {
  const STORAGE_KEY = 'sb-example-auth-token';
  const SNAPSHOT_KEY = 'financetracker.auth-snapshot.v1';
  const STORED_SESSION = {
    access_token: 'access',
    refresh_token: 'refresh',
    expires_at: 0,
    user: { id: 'user-1', email: 'parent@example.com' },
  };
  const SNAPSHOT = {
    userId: 'user-1',
    user: { role: 'admin', email: 'parent@example.com', displayName: 'Parent' },
    profile: { id: 'user-1', role: 'admin', display_name: 'Parent', family_id: 'family-1', created_at: '' },
    family: { id: 'family-1', name: 'Test Family' },
  };
  const storage = AsyncStorage as unknown as { getItem: jest.Mock; setItem: jest.Mock; removeItem: jest.Mock };
  const originalUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    storage.getItem.mockImplementation(async (key: string) => {
      if (key === STORAGE_KEY) return JSON.stringify(STORED_SESSION);
      if (key === SNAPSHOT_KEY) return JSON.stringify(SNAPSHOT);
      return null;
    });
  });

  afterEach(() => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = originalUrl;
    storage.getItem.mockImplementation(() => Promise.resolve(null));
  });

  it('opens straight into the app from the saved sign-in while the network is slow', async () => {
    authMock.getSession.mockImplementation(() => new Promise(() => {}));

    renderProvider();

    await waitFor(() => expect(screen.getByText('ready:admin')).toBeTruthy());
  });

  it('does not sign the user out when the token refresh hits a network error', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const gate = createInitializeGate();
    gate.release();
    mockProfileQueries(gate);
    storage.getItem.mockImplementation(async () => null);

    authMock.getSession
      .mockResolvedValueOnce({
        data: { session: null },
        error: new AuthRetryableFetchError('Failed to fetch', 0),
      })
      .mockResolvedValue({ data: { session: SESSION }, error: null });

    renderProvider();

    // Still restoring rather than dropping to the login screen...
    expect(screen.getByText('loading')).toBeTruthy();
    // ...and signed in once the retry succeeds.
    await waitFor(() => expect(screen.getByText('ready:admin')).toBeTruthy(), { timeout: 3000 });
  });

  it('forgets the saved sign-in when the session is gone', async () => {
    authMock.getSession.mockResolvedValue({ data: { session: null }, error: null });

    renderProvider();

    await waitFor(() => expect(screen.getByText('ready:anonymous')).toBeTruthy());
    await waitFor(() => expect(storage.removeItem).toHaveBeenCalledWith(SNAPSHOT_KEY));
  });
});
