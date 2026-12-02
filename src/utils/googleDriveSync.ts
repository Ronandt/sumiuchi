import { mergeProfileStats, normalizeProfileStats, type ProfileStats } from './profileStats';

//for client side google drive sync
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata openid profile';
const PROFILE_FILENAME = 'sumiuchi-profile.json';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

export interface GoogleUserInfo {
  name: string;
  picture?: string;
  sub?: string; //id
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
}

interface GisTokenClient {
  requestAccessToken: (opts?: { prompt?: '' | 'consent' | 'select_account' }) => void;
}

interface GisError {
  type?: string;
  message?: string;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            login_hint?: string;
            callback: (resp: TokenResponse) => void;
            error_callback?: (err: GisError) => void;
          }) => GisTokenClient;
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

const LINK_KEY = 'sumiuchi_google_link_v1';
const TOKEN_SESSION_KEY = 'sumiuchi_google_token_v1';

let cachedToken: string | null = null;
let tokenExpiresAt = 0;
let cachedFileId: string | null = null;
let gisLoadPromise: Promise<void> | null = null;

function restoreSessionToken(): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const raw = sessionStorage.getItem(TOKEN_SESSION_KEY);
    if (!raw) return;
    const data = JSON.parse(raw) as { token?: string; expiresAt?: number };
    if (typeof data?.token === 'string' && typeof data?.expiresAt === 'number' && Date.now() < data.expiresAt - 30_000) {
      cachedToken = data.token;
      tokenExpiresAt = data.expiresAt;
    } else {
      sessionStorage.removeItem(TOKEN_SESSION_KEY);
    }
  } catch {
    //storage blocked so stay in-memory
  }
}

function saveSessionToken(token: string, expiresAt: number): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(TOKEN_SESSION_KEY, JSON.stringify({ token, expiresAt }));
  } catch {
    //storage full or blocked
  }
}

function clearSessionToken(): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.removeItem(TOKEN_SESSION_KEY);
  } catch {
    //ignore
  }
}

restoreSessionToken();

export function getLinkedGoogleUser(): GoogleUserInfo | null {
  try {
    const raw = localStorage.getItem(LINK_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as GoogleUserInfo;
    return typeof data?.name === 'string' ? data : null;
  } catch {
    return null;
  }
}

function saveLinkedGoogleUser(user: GoogleUserInfo): void {
  try {
    localStorage.setItem(LINK_KEY, JSON.stringify(user));
  } catch {
    //storage full or blockedm, back to acc pickjer
  }
}


export function getTokenExpiresAt(): number {
  return cachedToken ? tokenExpiresAt : 0;
}

export function getGoogleClientId(): string {
  return (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim();
}

export function isGoogleSyncConfigured(): boolean {
  return getGoogleClientId().length > 0;
}

export function hasActiveGoogleToken(): boolean {
  return Boolean(cachedToken && Date.now() < tokenExpiresAt - 30_000);
}

function loadGisScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'));
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Failed to load Google Identity Services'));
    };
    document.head.appendChild(script);
  });
  return gisLoadPromise;
}

async function requestAccessToken(prompt: '' | 'select_account', loginHint?: string): Promise<string> {
  const clientId = getGoogleClientId();
  if (!clientId) throw new Error('VITE_GOOGLE_CLIENT_ID is not set');
  await loadGisScript();

  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) throw new Error('Google OAuth client unavailable');

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      ...(loginHint ? { login_hint: loginHint } : {}),
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          finish(() => reject(new Error(resp.error === 'access_denied' ? 'cancelled' : resp.error ?? 'cancelled')));
          return;
        }
        cachedToken = resp.access_token;
        tokenExpiresAt = Date.now() + (resp.expires_in ?? 3600) * 1000;
        saveSessionToken(cachedToken, tokenExpiresAt);
        finish(() => resolve(resp.access_token!));
      },
      error_callback: (err) => {
        const msg =
          err?.type === 'popup_closed' || err?.type === 'popup_failed_to_open'
            ? 'cancelled'
            : err?.message || err?.type || 'Google sign-in failed';
        finish(() => reject(new Error(msg)));
      },
    });
    client.requestAccessToken({ prompt });
  });
}

async function fetchUserInfo(token: string): Promise<GoogleUserInfo> {
  const resp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok) return { name: 'Google' };
  const data = (await resp.json()) as { sub?: string; name?: string; given_name?: string; picture?: string };
  return {
    name: data.given_name || data.name || 'Google',
    picture: data.picture,
    sub: data.sub,
  };
}

export class SyncExpiredError extends Error {
  constructor() {
    super('expired');
  }
}


function throwIfUnauthorized(resp: Response): void {
  if (resp.status === 401) {
    cachedToken = null;
    tokenExpiresAt = 0;
    clearSessionToken();
    throw new SyncExpiredError();
  }
}

async function findProfileFileId(token: string): Promise<string | null> {
  if (cachedFileId) return cachedFileId;
  const params = new URLSearchParams({
    spaces: 'appDataFolder',
    q: `name='${PROFILE_FILENAME}' and trashed=false`,
    fields: 'files(id)',
    pageSize: '1',
  });
  const resp = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  throwIfUnauthorized(resp);
  if (!resp.ok) throw new Error(`Drive list failed (${resp.status})`);
  const data = (await resp.json()) as { files?: Array<{ id: string }> };
  cachedFileId = data.files?.[0]?.id ?? null;
  return cachedFileId;
}

async function readRemoteProfile(token: string, fileId: string): Promise<ProfileStats | null> {
  const resp = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  throwIfUnauthorized(resp);
  if (resp.status === 404) {
    cachedFileId = null;
    return null;
  }
  if (!resp.ok) {
    throw new Error(`Drive read failed (${resp.status})`);
  }
  let raw: unknown;
  try {
    raw = await resp.json();
  } catch {
    throw new Error('Drive profile JSON is corrupted');
  }
  return normalizeProfileStats(raw);
}

async function writeRemoteProfile(
  token: string,
  stats: ProfileStats,
  existingFileId: string | null
): Promise<string> {
  const boundary = 'sumiuchi_drive_boundary';
  const metadata = existingFileId
    ? { name: PROFILE_FILENAME }
    : { name: PROFILE_FILENAME, parents: ['appDataFolder'] };

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${JSON.stringify(stats)}\r\n` +
    `--${boundary}--`;

  const url = existingFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=multipart&fields=id`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id';

  const resp = await fetch(url, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  throwIfUnauthorized(resp);
  if (resp.status === 404 && existingFileId) {
    cachedFileId = null;
    return writeRemoteProfile(token, stats, null);
  }
  if (!resp.ok) throw new Error(`Drive upload failed (${resp.status})`);
  const data = (await resp.json()) as { id?: string };
  cachedFileId = data.id ?? existingFileId;
  return cachedFileId ?? '';
}

let syncQueue: Promise<unknown> = Promise.resolve();

function enqueueSync<T>(task: () => Promise<T>): Promise<T> {
  const next = syncQueue.then(task, task);
  syncQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function syncWithToken(token: string, localStats: ProfileStats): Promise<ProfileStats> {
  let fileId = await findProfileFileId(token);
  const remote = fileId ? await readRemoteProfile(token, fileId) : null;
  //if readRemoteProfile saw 404, cachedFileId was cleared so create a new file
  if (fileId && !cachedFileId) {
    fileId = null;
  }
  const merged = remote ? mergeProfileStats(localStats, remote) : localStats;
  await writeRemoteProfile(token, merged, fileId);
  return merged;
}

//first link shows google's account picker
//(google still opens a brief popup...browser-only apps can't refresh tokens without backend bruh
export async function signInAndSyncProfile(localStats: ProfileStats): Promise<{
  user: GoogleUserInfo;
  merged: ProfileStats;
}> {
  const linked = getLinkedGoogleUser();
  const token = linked?.sub
    ? await requestAccessToken('', linked.sub)
    : await requestAccessToken('select_account');
  return enqueueSync(async () => {
    const user = await fetchUserInfo(token);
    saveLinkedGoogleUser(user);
    const merged = await syncWithToken(token, localStats);
    return { user, merged };
  });
}

export async function pushProfileIfSignedIn(localStats: ProfileStats): Promise<ProfileStats | null> {
  return enqueueSync(async () => {
    if (!hasActiveGoogleToken() || !cachedToken) return null;
    return syncWithToken(cachedToken, localStats);
  });
}

export function signOutGoogle(): void {
  const token = cachedToken;
  cachedToken = null;
  tokenExpiresAt = 0;
  cachedFileId = null;
  clearSessionToken();
  try {
    localStorage.removeItem(LINK_KEY);
  } catch {
    //ignore
  }
  if (token) {
    if (window.google?.accounts?.oauth2) {
      window.google.accounts.oauth2.revoke(token);
    } else if (typeof fetch !== 'undefined') {
      fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }),
        keepalive: true,
      }).catch(() => {});
    }
  }
}
