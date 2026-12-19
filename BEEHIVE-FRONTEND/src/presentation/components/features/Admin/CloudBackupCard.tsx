import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle, Cloud, Download, Loader2, RefreshCw, X } from 'lucide-react'
import { toast } from '../../common/ToastNotification'
import {
  backupToDriveNow,
  connectGoogleDrive,
  disconnectGoogleDrive,
  getCloudBackupConfig,
  getCloudBackupState,
  restoreLatestFromDrive,
  setAutoBackup,
  subscribeCloudBackup,
  type CloudBackupState,
} from '../../../../local/cloudBackup'
import { MIN_BACKUP_PASSPHRASE_LENGTH } from '../../../../local/backupCrypto'

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Never'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Never'
  return d.toLocaleString()
}

export const CloudBackupCard = () => {
  const [state, setState] = useState<CloudBackupState>(() => getCloudBackupState())
  const [clientId, setClientId] = useState(() => getCloudBackupConfig().clientId)
  const [passphrase, setPassphrase] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [backingUp, setBackingUp] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [confirmRestore, setConfirmRestore] = useState(false)

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://beehive-pwa.netlify.app'
  const busy = connecting || backingUp || restoring || state.syncing

  useEffect(() => {
    const unsubscribe = subscribeCloudBackup(setState)
    // Refresh once on mount in case the state changed before this card rendered
    setState(getCloudBackupState())
    return unsubscribe
  }, [])

  const handleConnect = async () => {
    if (!clientId.trim()) {
      toast.error('Client ID Required', 'Paste your Google OAuth Client ID first')
      return
    }
    if (passphrase.length < MIN_BACKUP_PASSPHRASE_LENGTH) {
      toast.error('Passphrase Too Short', `Use at least ${MIN_BACKUP_PASSPHRASE_LENGTH} characters`)
      return
    }
    setConnecting(true)
    try {
      const res = await connectGoogleDrive({ clientId: clientId.trim(), passphrase, autoBackup: true })
      toast.success(
        'Google Drive Connected',
        `Encrypted backup uploaded${res.email ? ` for ${res.email}` : ''}`
      )
      setPassphrase('')
    } catch (error: any) {
      toast.error('Connection Failed', error?.message || 'Could not connect Google Drive')
    } finally {
      setConnecting(false)
    }
  }

  const handleBackupNow = async () => {
    setBackingUp(true)
    try {
      const res = await backupToDriveNow({ interactive: true })
      toast.success('Backup Uploaded', `Encrypted snapshot saved at ${new Date(res.at).toLocaleTimeString()}`)
    } catch (error: any) {
      toast.error('Backup Failed', error?.message || 'Could not upload the backup')
    } finally {
      setBackingUp(false)
    }
  }

  const runRestore = async (overridePassphrase?: string, alreadyPrompted = false): Promise<void> => {
    setRestoring(true)
    try {
      const res = await restoreLatestFromDrive({ interactive: true, passphrase: overridePassphrase })
      toast.success('Backup Restored', `Restored ${res.restored} records from ${res.file}. Reloading...`)
      setTimeout(() => window.location.reload(), 1000)
    } catch (error: any) {
      const message = String(error?.message || '')
      const needsPassphrase = error?.code === 'WRONG_PASSPHRASE' || /passphrase/i.test(message)
      if (needsPassphrase && !alreadyPrompted) {
        const entered = window.prompt('Enter the backup passphrase for your Google Drive backups:')
        if (entered) {
          await runRestore(entered, true)
          return
        }
        toast.info('Restore Cancelled', 'No passphrase entered')
      } else {
        toast.error('Restore Failed', message || 'Could not restore the backup')
      }
    } finally {
      setRestoring(false)
    }
  }

  const handleRestoreClick = async () => {
    if (!confirmRestore) {
      setConfirmRestore(true)
      return
    }
    setConfirmRestore(false)
    await runRestore()
  }

  const handleDisconnect = () => {
    disconnectGoogleDrive()
    setPassphrase('')
    setConfirmRestore(false)
    toast.info(
      'Google Drive Disconnected',
      'Automatic backups are off on this device. Existing backups remain in your Drive.'
    )
  }

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden lg:col-span-2">
      <div className="px-6 py-4 border-b border-gray-100 bg-gray-50/80">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-blue-50 text-blue-600">
            <Cloud className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Cloud Backup — Google Drive</h2>
            <p className="text-sm text-gray-500">
              Automatic encrypted backups to your own Google Drive (free, no server) — protects against a lost,
              wiped or reset device
            </p>
          </div>
        </div>
      </div>

      <div className="px-6 py-5 space-y-4">
        {!state.connected ? (
          <>
            <ol className="list-decimal ml-5 space-y-1.5 text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-lg p-4">
              <li>
                Go to <span className="font-medium">console.cloud.google.com</span> → create or select a project.
              </li>
              <li>
                <span className="font-medium">APIs &amp; Services → Library</span> → search <span className="font-medium">Google Drive API</span> →{' '}
                <span className="font-medium">Enable</span>.
              </li>
              <li>
                <span className="font-medium">OAuth consent screen</span>: External · app name (e.g. BEEHIVE POS) · support
                email · add your Google account as a <span className="font-medium">Test user</span> (or publish the app).
              </li>
              <li>
                <span className="font-medium">Credentials → Create credentials → OAuth client ID → Web application</span>.
              </li>
              <li>
                Under <span className="font-medium">Authorized JavaScript origins</span> add:{' '}
                <code className="px-1 py-0.5 bg-white border border-gray-200 rounded text-[11px] break-all">{origin}</code>
                <span className="text-gray-500"> (and </span>
                <code className="px-1 py-0.5 bg-white border border-gray-200 rounded text-[11px]">http://localhost:5173</code>
                <span className="text-gray-500"> if testing locally)</span>.
              </li>
              <li>
                Copy the <span className="font-medium">Client ID</span> and paste it below with a backup passphrase.
              </li>
            </ol>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="googleClientId" className="block text-sm font-medium text-gray-700 mb-1">
                  Google OAuth Client ID
                </label>
                <input
                  id="googleClientId"
                  type="text"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="1234567890-xxxxx.apps.googleusercontent.com"
                  disabled={busy}
                  className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div>
                <label htmlFor="backupPassphrase" className="block text-sm font-medium text-gray-700 mb-1">
                  Backup passphrase (min {MIN_BACKUP_PASSPHRASE_LENGTH} characters)
                </label>
                <div className="relative">
                  <input
                    id="backupPassphrase"
                    type={showPass ? 'text' : 'password'}
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder="Used to encrypt every backup"
                    disabled={busy}
                    autoComplete="new-password"
                    className="w-full h-10 pl-3 pr-10 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-gray-500 hover:text-gray-800"
                  >
                    {showPass ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  id="connectGoogleDriveBtn"
                  onClick={handleConnect}
                  disabled={busy}
                  className="w-full h-10 px-4 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 inline-flex items-center justify-center gap-2"
                >
                  {connecting || state.syncing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Connecting...
                    </>
                  ) : (
                    <>
                      <Cloud className="h-4 w-4" />
                      Connect Google Drive
                    </>
                  )}
                </button>
              </div>
            </div>

            <p className="text-xs text-gray-500">
              The Client ID is a public identifier (not a secret). Your backups are encrypted with your passphrase
              (AES-256-GCM) <span className="font-medium">before</span> leaving this device. The passphrase is kept on
              this device so automatic backups can run — remember it, you will need it to restore on another device.
              The app only gets access to files it creates itself (<code>drive.file</code> scope).
            </p>

            {state.lastError && (
              <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{state.lastError}</span>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-green-100 text-green-800 text-sm font-medium">
                <CheckCircle className="h-4 w-4" />
                Connected{state.connectedEmail ? `: ${state.connectedEmail}` : ''}
              </span>
              <span className="text-sm text-gray-600">
                Last backup: <span className="font-semibold text-gray-900">{formatDateTime(state.lastBackupAt)}</span>
              </span>
              {state.needsAuth && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-medium">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Reconnect needed
                </span>
              )}
            </div>

            <label className="flex items-center justify-between gap-4 p-3 bg-gray-50 border border-gray-200 rounded-lg cursor-pointer">
              <span>
                <span className="block text-sm font-medium text-gray-900">Automatic backup</span>
                <span className="block text-xs text-gray-500">
                  Uploads an encrypted snapshot a few seconds after every order/stock change (and when back online).
                </span>
              </span>
              <input
                type="checkbox"
                checked={state.autoBackup}
                onChange={(e) => {
                  setAutoBackup(e.target.checked)
                  toast.info(
                    e.target.checked ? 'Auto Backup Enabled' : 'Auto Backup Disabled',
                    e.target.checked
                      ? 'Changes will be backed up automatically'
                      : 'Use "Backup Now" to upload snapshots manually'
                  )
                }}
                className="h-5 w-5 accent-blue-600"
              />
            </label>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                id="backupNowBtn"
                onClick={handleBackupNow}
                disabled={busy}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-100 text-blue-900 hover:bg-blue-200 transition-colors text-sm font-medium disabled:opacity-50"
              >
                {backingUp ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                {backingUp ? 'Backing up...' : 'Backup Now'}
              </button>
              <button
                type="button"
                id="restoreDriveBtn"
                onClick={handleRestoreClick}
                disabled={busy}
                onBlur={() => setConfirmRestore(false)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg transition-colors text-sm font-medium disabled:opacity-50 ${
                  confirmRestore
                    ? 'bg-red-600 text-white hover:bg-red-700'
                    : 'bg-green-100 text-green-800 hover:bg-green-200'
                }`}
              >
                {restoring ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {restoring
                  ? 'Restoring...'
                  : confirmRestore
                    ? 'Click again to confirm restore (replaces local data)'
                    : 'Restore Latest from Drive'}
              </button>
              <button
                type="button"
                id="disconnectDriveBtn"
                onClick={handleDisconnect}
                disabled={busy}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors text-sm font-medium disabled:opacity-50"
              >
                <X className="h-4 w-4" />
                Disconnect
              </button>
            </div>

            {state.lastError && (
              <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{state.lastError}</span>
              </div>
            )}

            <p className="text-xs text-gray-500">
              Snapshots are encrypted (AES-256-GCM) with your passphrase before upload and stored in the app-only
              folder <span className="font-medium">BEEHIVE POS Backups</span> in your Google Drive; the newest 12
              snapshots are kept. Staff accounts and the manager PIN are never included. Restoring keeps this device's
              staff accounts and PIN intact.
            </p>
          </>
        )}
      </div>
    </div>
  )
}
