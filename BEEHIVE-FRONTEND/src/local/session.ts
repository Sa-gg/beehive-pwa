// ============================================================================
// Local session helpers. Tokens are simple local identifiers (`local.<userId>`)
// and the current user id is also persisted so services can attribute actions
// (processedBy / authorizedBy) without a server-side JWT.
// ============================================================================

const SESSION_USER_KEY = 'beehive.session.userId';
const AUTH_STORAGE_KEY = 'auth-storage';

let currentUserId: string | null = null;

export function makeToken(userId: string): string {
  return `local.${userId}`;
}

export function userIdFromToken(token: string | null | undefined): string | null {
  if (!token || typeof token !== 'string') return null;
  const match = token.match(/^local\.(.+)$/);
  return match ? match[1] : null;
}

function safeLocalStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // access denied (private mode etc.)
  }
  return null;
}

export function setSessionUser(userId: string | null): void {
  currentUserId = userId;
  const ls = safeLocalStorage();
  try {
    if (!ls) return;
    if (userId) ls.setItem(SESSION_USER_KEY, userId);
    else ls.removeItem(SESSION_USER_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getSessionUserId(): string | null {
  if (currentUserId) return currentUserId;
  const ls = safeLocalStorage();
  if (!ls) return null;
  try {
    const stored = ls.getItem(SESSION_USER_KEY);
    if (stored) {
      currentUserId = stored;
      return stored;
    }
    // Fall back to the zustand-persisted auth store (survives reloads)
    const raw = ls.getItem(AUTH_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const token = parsed?.state?.token;
      const fromToken = userIdFromToken(token);
      if (fromToken) {
        currentUserId = fromToken;
        return fromToken;
      }
      const fromUser = parsed?.state?.user?.id;
      if (typeof fromUser === 'string') {
        currentUserId = fromUser;
        return fromUser;
      }
    }
  } catch {
    // ignore malformed storage
  }
  return null;
}
