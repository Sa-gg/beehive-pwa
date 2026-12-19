import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle,
  Loader2,
  RefreshCw,
  Copy,
  Zap,
  X,
} from 'lucide-react'
import { toast } from '../../common/ToastNotification'
import {
  connectFirebaseSync,
  disconnectFirebaseSync,
  getFirebaseSyncConfig,
  getFirebaseSyncState,
  retryFirebaseSync,
  subscribeFirebaseSync,
  syncNowFirebase,
  type FirebaseSyncState,
} from '../../../../local/firebaseSync'

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Never'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Never'
  return d.toLocaleString()
}

export const FirebaseSyncCard = () => {
  const [state, setState] = useState<FirebaseSyncState>(() => getFirebaseSyncState())
  const [configText, setConfigText] = useState(() => getFirebaseSyncConfig().configJson)
  const [email, setEmail] = useState(() => getFirebaseSyncConfig().syncEmail)
  const [password, setPassword] = useState('')
  const [connecting, setConnecting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [showRules, setShowRules] = useState(false)

  const busyNow = connecting || busy || state.connecting

  useEffect(() => {
    const unsubscribe = subscribeFirebaseSync(setState)
    setState(getFirebaseSyncState())
    return unsubscribe
  }, [])

  const handleConnect = async () => {
    if (!configText.trim()) {
      toast.error('Config Required', 'Paste your Firebase web config (firebaseConfig object)')
      return
    }
    if (!email.trim()) {
      toast.error('Email Required', 'Enter the sync account email')
      return
    }
    if (!password) {
      toast.error('Password Required', 'Enter the sync account password')
      return
    }
    setConnecting(true)
    try {
      const res = await connectFirebaseSync({ configText, email, password })
      setPassword('')
      toast.success(
        'Live Sync Connected',
        `Signed in as ${res.email || email} — initial sync is running in the background`
      )
    } catch (error: any) {
      toast.error('Connection Failed', error?.message || 'Could not connect to Firebase')
    } finally {
      setConnecting(false)
    }
  }

  const handleSyncNow = async () => {
    setBusy(true)
    try {
      await syncNowFirebase()
      toast.success('Sync Complete', 'Local changes pushed to Firestore')
    } catch (error: any) {
      toast.error('Sync Failed', error?.message || 'Could not sync now')
    } finally {
      setBusy(false)
    }
  }

  const handleRetry = async () => {
    setBusy(true)
    try {
      await retryFirebaseSync()
      toast.info('Live Sync Restarted', 'Re-attaching to Firestore — initial sync running')
    } catch (error: any) {
      toast.error('Retry Failed', error?.message || 'Could not restart sync')
    } finally {
      setBusy(false)
    }
  }

  const handleDisconnect = async () => {
    setBusy(true)
    try {
      await disconnectFirebaseSync()
      toast.info('Live Sync Disconnected', 'Automatic real-time sync stopped on this device')
    } finally {
      setBusy(false)
    }
  }

  const handleCopyRules = async () => {
    if (!state.rules) return
    try {
      await navigator.clipboard.writeText(state.rules)
      toast.success('Rules Copied', 'Paste them into Firestore → Rules and press Publish')
    } catch {
      toast.error('Copy Failed', 'Select the rules text and copy it manually')
    }
  }

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden lg:col-span-2">
      <div className="px-6 py-4 border-b border-gray-100 bg-gray-50/80">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-orange-50 text-orange-500">
            <Zap className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Live Sync — Firebase Firestore (free)</h2>
            <p className="text-sm text-gray-500">
              Real-time multi-device sync — offline-first (IndexedDB stays primary); requires a free Firebase
              project on the Spark plan
            </p>
          </div>
        </div>
      </div>

      <div className="px-6 py-5 space-y-4">
        {!state.connected ? (
          <>
            {connecting || state.connecting ? (
              <div className="flex items-center gap-2 text-sm text-blue-700 bg-blue-50 border border-blue-200 rounded-lg p-3">
                <Loader2 className="h-4 w-4 animate-spin" />
                Connecting to Firebase and starting initial sync...
              </div>
            ) : null}

            <ol className="list-decimal ml-5 space-y-1.5 text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-lg p-4">
              <li>
                Go to <span className="font-medium">console.firebase.google.com</span> → <span className="font-medium">Add project</span>{' '}
                (Google Analytics optional). Keep the free <span className="font-medium">Spark plan</span> — no credit card.
              </li>
              <li>
                <span className="font-medium">Build → Authentication → Get started → Sign-in method → Email/Password</span>: Enable → Save.
                Then <span className="font-medium">Users → Add user</span>: create a dedicated sync account (e.g.{' '}
                <code className="px-1 bg-white border border-gray-200 rounded">sync@yourcafe.com</code> + strong password) and copy its{' '}
                <span className="font-medium">UID</span>.
              </li>
              <li>
                <span className="font-medium">Build → Firestore Database → Create database</span> → Production mode → choose a nearby region
                (e.g. asia-southeast1) → Create.
              </li>
              <li>
                Open <span className="font-medium">Firestore → Rules</span>, replace with the rules below (your sync account UID) and press{' '}
                <span className="font-medium">Publish</span>:
                <pre className="mt-1.5 p-2 bg-gray-900 text-gray-100 rounded text-[10.5px] leading-snug overflow-x-auto whitespace-pre">{`rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if request.auth != null &&
        request.auth.uid == 'PASTE_SYNC_UID_HERE';
    }
  }
}`}</pre>
                <span className="text-gray-500">After connecting once, the exact rules with your UID are shown under “Security rules” below.</span>
              </li>
              <li>
                <span className="font-medium">Project settings (gear) → General → Your apps → Web (&lt;/&gt;)</span>: register an app and copy the{' '}
                <code className="px-1 bg-white border border-gray-200 rounded">firebaseConfig</code> object.
              </li>
              <li>Paste the config, sync email and password below → <span className="font-medium">Connect Live Sync</span>.</li>
            </ol>

            <div className="grid gap-3">
              <div>
                <label htmlFor="firebaseConfigInput" className="block text-sm font-medium text-gray-700 mb-1">
                  Firebase web config (firebaseConfig)
                </label>
                <textarea
                  id="firebaseConfigInput"
                  value={configText}
                  onChange={(e) => setConfigText(e.target.value)}
                  rows={5}
                  disabled={busyNow}
                  spellCheck={false}
                  placeholder={`const firebaseConfig = {\n  apiKey: "...",\n  authDomain: "your-project.firebaseapp.com",\n  projectId: "your-project",\n  appId: "..."\n};`}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="firebaseSyncEmail" className="block text-sm font-medium text-gray-700 mb-1">
                    Sync account email
                  </label>
                  <input
                    id="firebaseSyncEmail"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={busyNow}
                    placeholder="sync@yourcafe.com"
                    autoComplete="off"
                    className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label htmlFor="firebaseSyncPassword" className="block text-sm font-medium text-gray-700 mb-1">
                    Sync account password
                  </label>
                  <input
                    id="firebaseSyncPassword"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={busyNow}
                    placeholder="Not stored by the app"
                    autoComplete="new-password"
                    className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                id="connectFirebaseBtn"
                onClick={handleConnect}
                disabled={busyNow}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-orange-500 text-white text-sm font-medium hover:bg-orange-600 disabled:opacity-50"
              >
                {connecting || state.connecting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Zap className="h-4 w-4" />
                )}
                {connecting || state.connecting ? 'Connecting...' : 'Connect Live Sync'}
              </button>
            </div>

            {state.lastError && (
              <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{state.lastError}</span>
              </div>
            )}

            <p className="text-xs text-gray-500">
              Synced: orders, menu/items, add-ons & variants, recipes/ingredients, inventory, stock transactions, expenses and
              loyalty. <span className="font-medium">Not synced:</span> staff accounts, manager PIN, device settings and uploaded
              images (they stay on-device). Data is stored in your own Firebase project; only the allowed sync account UID can
              read/write it via the rules above. Link sync only on devices you trust.
            </p>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-green-100 text-green-800 text-sm font-medium">
                <CheckCircle className="h-4 w-4" />
                Connected: {state.email || 'sync account'}
              </span>
              {state.online ? (
                state.initialLoading ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 text-xs font-medium">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Initial sync...
                  </span>
                ) : state.syncing ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-medium">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Syncing{state.pending > 0 ? ` (${state.pending})` : '...'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-medium">
                    Up to date
                  </span>
                )
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gray-100 text-gray-700 text-xs font-medium">
                  Offline — changes will sync when online
                </span>
              )}
              <span className="text-sm text-gray-600">
                Last sync: <span className="font-semibold text-gray-900">{formatDateTime(state.lastSyncAt)}</span>
              </span>
            </div>

            <div className="text-xs text-gray-500 space-y-0.5">
              <p>
                Project: <span className="font-medium text-gray-700">{state.projectId}</span> · UID:{' '}
                <span className="font-mono text-gray-700">{state.uid}</span>
              </p>
              <p>Changes push automatically ~1s after any order/stock/product update; remote changes arrive in real time.</p>
            </div>

            {state.lastError && (
              <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="space-y-2">
                  <p>{state.lastError}</p>
                  <button
                    type="button"
                    onClick={() => setShowRules(true)}
                    className="text-xs underline font-medium"
                  >
                    Show security rules with my UID
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                id="firebaseSyncNowBtn"
                onClick={handleSyncNow}
                disabled={busyNow || !state.online}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-orange-100 text-orange-900 hover:bg-orange-200 transition-colors text-sm font-medium disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Sync Now
              </button>
              <button
                type="button"
                id="firebaseRetryBtn"
                onClick={handleRetry}
                disabled={busyNow || !state.online}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-100 text-amber-900 hover:bg-amber-200 transition-colors text-sm font-medium disabled:opacity-50"
              >
                <RefreshCw className="h-4 w-4" />
                Retry / Reconnect
              </button>
              <button
                type="button"
                id="firebaseRulesToggleBtn"
                onClick={() => setShowRules((v) => !v)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors text-sm font-medium"
              >
                {showRules ? 'Hide Security Rules' : 'Show Security Rules'}
              </button>
              <button
                type="button"
                id="firebaseDisconnectBtn"
                onClick={handleDisconnect}
                disabled={busyNow}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors text-sm font-medium disabled:opacity-50"
              >
                <X className="h-4 w-4" />
                Disconnect
              </button>
            </div>

            {showRules && state.rules && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-gray-600">
                    Paste into <span className="font-medium">Firestore → Rules</span> and press Publish:
                  </p>
                  <button
                    type="button"
                    id="firebaseRulesCopyBtn"
                    onClick={handleCopyRules}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-gray-100 hover:bg-gray-200 text-xs font-medium text-gray-700"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </button>
                </div>
                <pre className="p-3 bg-gray-900 text-gray-100 rounded-lg text-[11px] leading-snug overflow-x-auto whitespace-pre">
                  {state.rules}
                </pre>
              </div>
            )}

            <p className="text-xs text-gray-500">
              Uses your Firebase project (free Spark plan: 1 GiB storage, 20K writes/day, 50K reads/day). Only the sync
              account UID in the rules can access data. Staff accounts, manager PIN, settings and images are never uploaded.
              Conflicts resolve local-first: pending local edits win; otherwise the latest synced copy wins.
            </p>
          </>
        )}
      </div>
    </div>
  )
}
