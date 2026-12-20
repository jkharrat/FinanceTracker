import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import type { Profile, Family } from '../types';

/**
 * A copy of the signed-in user's profile, kept on the device so the app can
 * open straight into the right screen on the next launch instead of waiting
 * for the network. It holds nothing secret: only what the app already shows.
 */
export type SnapshotUser =
  | { role: 'admin'; email: string; displayName: string }
  | { role: 'kid'; kidId: string; name: string };

export interface AuthSnapshot {
  userId: string;
  user: SnapshotUser;
  profile: Profile;
  family: Family | null;
}

const SNAPSHOT_KEY = 'financetracker.auth-snapshot.v1';

/**
 * Same key supabase-js picks by default (`sb-<project ref>-auth-token`). It is
 * passed to the client explicitly so this module can read the stored session
 * without going through the client's lock, which may be busy on the network.
 */
export function getAuthStorageKey(url: string | undefined = process.env.EXPO_PUBLIC_SUPABASE_URL): string | null {
  if (!url) return null;
  try {
    return `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;
  } catch {
    return null;
  }
}

/** The session supabase-js saved on this device, read straight from storage. */
export async function readStoredSession(): Promise<Session | null> {
  const key = getAuthStorageKey();
  if (!key) return null;
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.access_token && parsed?.refresh_token && parsed?.user?.id) {
      return parsed as Session;
    }
  } catch {
    // unreadable storage counts as no session
  }
  return null;
}

export async function loadSnapshot(): Promise<AuthSnapshot | null> {
  try {
    const raw = await AsyncStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.userId && parsed?.user?.role && parsed?.profile) {
      return parsed as AuthSnapshot;
    }
  } catch {
    // ignore a corrupt snapshot; the normal sign-in path still works
  }
  return null;
}

export async function saveSnapshot(snapshot: AuthSnapshot): Promise<void> {
  try {
    await AsyncStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // best effort
  }
}

export async function clearSnapshot(): Promise<void> {
  try {
    await AsyncStorage.removeItem(SNAPSHOT_KEY);
  } catch {
    // best effort
  }
}
