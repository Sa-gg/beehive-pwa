import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './presentation/App.tsx'
import { initCloudBackupAutoSync } from './local/cloudBackup'

// Start listening for local data changes so Google Drive auto-backup runs
// whenever the device is connected to the internet.
initCloudBackupAutoSync()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
