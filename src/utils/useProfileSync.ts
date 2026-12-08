import { useCallback, useEffect, useRef, useState } from 'react';
import type { RunResult } from '../types';
import {
  enrichProfileForSync,
  loadProfileStats,
  recordPartialCharsInProfile,
  recordRunInProfile,
  saveProfileStats,
  type ProfileStats,
  type XpGain,
} from './profileStats';
import {
  loadPersonalBests,
  mergePersonalBests,
  savePersonalBests,
  type PersonalBestsMap,
} from './storage';
import {
  getLinkedGoogleUser,
  getTokenExpiresAt,
  pushProfileIfSignedIn,
  signInAndSyncProfile,
  signOutGoogle,
  SyncExpiredError,
  type GoogleUserInfo,
} from './googleDriveSync';

//manages local profile progression stats and Google Drive AppData sync lifecycle
export function useProfileSync(onBestsMerged?: (bests: PersonalBestsMap) => void) {
  const [profileStats, setProfileStats] = useState<ProfileStats>(() => loadProfileStats());
  const onBestsMergedRef = useRef(onBestsMerged);
  onBestsMergedRef.current = onBestsMerged;
  const [googleUser, setGoogleUser] = useState<GoogleUserInfo | null>(() => getLinkedGoogleUser());
  const [syncPaused, setSyncPaused] = useState(
    () => getLinkedGoogleUser() !== null && getTokenExpiresAt() <= Date.now() + 30_000
  );
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [tokenExpiresAt, setTokenExpiresAt] = useState(() => getTokenExpiresAt());
  const [lastXpGain, setLastXpGain] = useState<XpGain | null>(null);

  const profileStatsRef = useRef<ProfileStats>(profileStats);
  profileStatsRef.current = profileStats;
  const syncGenRef = useRef(0);
  const syncInFlightRef = useRef(0);

  const applyMergedProfile = useCallback((merged: ProfileStats) => {
    profileStatsRef.current = merged;
    saveProfileStats(merged);
    setProfileStats(merged);
    if (merged.bests && Object.keys(merged.bests).length > 0) {
      const nextBests = mergePersonalBests(loadPersonalBests(), merged.bests);
      savePersonalBests(nextBests);
      onBestsMergedRef.current?.(nextBests);
    }
  }, []);

  //upload after a run; local stats are already saved, so failures flip the label to paused and surface non-expiry errors
  const syncProfileInBackground = useCallback((nextProfile: ProfileStats) => {
    if (getTokenExpiresAt() === 0) {
      if (getLinkedGoogleUser()) setSyncPaused(true);
      return;
    }
    const gen = syncGenRef.current;
    syncInFlightRef.current += 1;
    setSyncBusy(true);
    pushProfileIfSignedIn(enrichProfileForSync(nextProfile))
      .then((merged) => {
        if (syncGenRef.current !== gen) return;
        if (merged) {
          applyMergedProfile(merged);
          setSyncError(null);
        } else {
          setSyncPaused(true);
        }
      })
      .catch((err) => {
        if (syncGenRef.current !== gen) return;
        setSyncPaused(true);
        if (!(err instanceof SyncExpiredError)) {
          setSyncError(err instanceof Error ? err.message : 'Google sync failed');
        }
      })
      .finally(() => {
        syncInFlightRef.current = Math.max(0, syncInFlightRef.current - 1);
        if (syncInFlightRef.current === 0) setSyncBusy(false);
      });
  }, [applyMergedProfile]);

  //flip to paused the moment the hour-long token runs out, so "Synced" is never stale
  useEffect(() => {
    if (!tokenExpiresAt) return;
    const ms = tokenExpiresAt - 30_000 - Date.now();
    if (ms <= 0) {
      setSyncPaused(true);
      return;
    }
    const id = window.setTimeout(() => setSyncPaused(true), ms);
    return () => window.clearTimeout(id);
  }, [tokenExpiresAt]);

  const recordCompletedRun = useCallback(
    (result: RunResult) => {
      const prevChars = profileStatsRef.current.totalChars;
      const nextProfile = recordRunInProfile(profileStatsRef.current, result);
      setLastXpGain({ runId: result.id, fromChars: prevChars, toChars: nextProfile.totalChars });
      profileStatsRef.current = nextProfile;
      saveProfileStats(nextProfile);
      setProfileStats(nextProfile);
      syncProfileInBackground(nextProfile);
    },
    [syncProfileInBackground]
  );

  const recordAbortedChars = useCallback(
    (chars: number) => {
      if (chars <= 0) return;
      const prevChars = profileStatsRef.current.totalChars;
      const nextProfile = recordPartialCharsInProfile(profileStatsRef.current, chars);
      setLastXpGain({ runId: `aborted-${Date.now()}`, fromChars: prevChars, toChars: nextProfile.totalChars });
      profileStatsRef.current = nextProfile;
      saveProfileStats(nextProfile);
      setProfileStats(nextProfile);
      syncProfileInBackground(nextProfile);
    },
    [syncProfileInBackground]
  );

  const handleGoogleSync = useCallback(async () => {
    const gen = syncGenRef.current;
    syncInFlightRef.current += 1;
    setSyncBusy(true);
    setSyncError(null);
    try {
      const { user, merged } = await signInAndSyncProfile(enrichProfileForSync(profileStatsRef.current));
      if (syncGenRef.current !== gen) return;
      applyMergedProfile(merged);
      setGoogleUser(user);
      setSyncPaused(false);
      setTokenExpiresAt(getTokenExpiresAt());
    } catch (err) {
      if (syncGenRef.current !== gen) return;
      const msg = err instanceof Error ? err.message : 'Google sync failed';
      if (msg !== 'cancelled') {
        setSyncError(msg);
      }
    } finally {
      syncInFlightRef.current = Math.max(0, syncInFlightRef.current - 1);
      if (syncInFlightRef.current === 0) setSyncBusy(false);
    }
  }, [applyMergedProfile]);

  const handleGoogleSignOut = useCallback(() => {
    syncGenRef.current += 1;
    signOutGoogle();
    setGoogleUser(null);
    setSyncPaused(false);
    setTokenExpiresAt(0);
    setSyncError(null);
  }, []);

  return {
    profileStats,
    lastXpGain,
    googleUser,
    syncPaused,
    syncBusy,
    syncError,
    recordCompletedRun,
    recordAbortedChars,
    handleGoogleSync,
    handleGoogleSignOut,
  };
}
