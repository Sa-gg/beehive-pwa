import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle,
  Loader2,
  Printer,
  RefreshCw,
  Trash2,
  Usb,
  Wifi,
  Bluetooth,
} from 'lucide-react'
import type { DiscoveredPrinter, PrinterProfile } from '@delicity/capacitor-thermal-printer'
import { toast } from '../../common/ToastNotification'
import {
  connectNativePrinter,
  discoverNativePrinters,
  getNativePrinterState,
  getPaperWidthSetting,
  isNativeApp,
  printNativeTestPage,
  removeNativePrinter,
  setPaperWidthSetting,
  type PaperWidthMm,
} from '../../../../local/nativePrinter'

function transportIcon(transport: string) {
  if (transport === 'wifi' || transport === 'ethernet') return <Wifi className="h-4 w-4" />
  if (transport === 'bluetooth' || transport === 'ble') return <Bluetooth className="h-4 w-4" />
  return <Usb className="h-4 w-4" />
}

const TRANSPORT_LABEL: Record<string, string> = {
  wifi: 'Wi-Fi',
  ethernet: 'Ethernet',
  bluetooth: 'Bluetooth',
  ble: 'Bluetooth LE',
  usb: 'USB',
}

const ADAPTER_LABEL: Record<string, string> = {
  escpos: 'ESC/POS',
  epson: 'Epson SDK',
  star: 'Star SDK',
  brother: 'Brother SDK',
  zebra: 'Zebra',
  rawTcp: 'Raw TCP',
}

export const PrinterSettingsCard = () => {
  const native = isNativeApp()
  const [defaultPrinter, setDefaultPrinter] = useState<PrinterProfile | null>(null)
  const [savedPrinters, setSavedPrinters] = useState<PrinterProfile[]>([])
  const [discovered, setDiscovered] = useState<DiscoveredPrinter[]>([])
  const [paperWidth, setPaperWidth] = useState<PaperWidthMm>(() => getPaperWidthSetting())
  const [scanning, setScanning] = useState(false)
  const [connectingId, setConnectingId] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const refreshState = async () => {
    if (!native) return
    try {
      const state = await getNativePrinterState()
      setDefaultPrinter(state.defaultPrinter)
      setSavedPrinters(state.savedPrinters)
      setLoadError(null)
    } catch (err: any) {
      setLoadError(err?.message || 'Could not read printer settings')
    }
  }

  useEffect(() => {
    void refreshState()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handlePaperWidth = (value: PaperWidthMm) => {
    setPaperWidth(value)
    setPaperWidthSetting(value)
  }

  const handleScan = async () => {
    setScanning(true)
    setLoadError(null)
    try {
      const printers = await discoverNativePrinters(8000)
      setDiscovered(printers)
      if (printers.length === 0) {
        toast.info(
          'No printers found',
          'Make sure the printer is switched on and nearby (Bluetooth paired or on the same Wi-Fi network).',
        )
      }
    } catch (err: any) {
      const message = err?.message || 'Printer scan failed'
      setLoadError(message)
      toast.error('Scan Failed', message)
    } finally {
      setScanning(false)
    }
  }

  const handleConnect = async (printer: DiscoveredPrinter) => {
    setConnectingId(printer.id)
    try {
      const res = await connectNativePrinter(printer.id, paperWidth)
      if (res.connected) {
        toast.success(
          'Printer Connected',
          `${printer.name} is now the default receipt printer${res.paperWidthMm ? ` (${res.paperWidthMm}mm)` : ''}`,
        )
        await refreshState()
      } else {
        toast.error('Connection Failed', res.error || 'Could not connect to the printer')
      }
    } finally {
      setConnectingId(null)
    }
  }

  const handleRemove = async (printer: PrinterProfile) => {
    setRemovingId(printer.id)
    try {
      await removeNativePrinter(printer.id)
      toast.info('Printer Removed', `${printer.name} was removed from saved printers`)
      await refreshState()
    } catch (err: any) {
      toast.error('Remove Failed', err?.message || 'Could not remove the printer')
    } finally {
      setRemovingId(null)
    }
  }

  const handleTest = async () => {
    setTesting(true)
    try {
      const res = await printNativeTestPage()
      if (res.ok) {
        toast.success('Test Page Sent', 'If you can read the test page, printing works!')
      } else if (res.reason === 'no-printer') {
        toast.warning('No printer set up', 'Find and connect a printer first.')
      } else {
        toast.error('Test Print Failed', res.error || 'Could not print to the printer')
      }
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden lg:col-span-2">
      <div className="px-6 py-4 border-b border-gray-100 bg-gray-50/80">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-orange-50 text-orange-500">
            <Printer className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Receipt Printer — Thermal (Android app)</h2>
            <p className="text-sm text-gray-500">
              Print receipts directly to an ESC/POS thermal printer (Bluetooth, Wi-Fi/LAN or USB) from the
              BEEHIVE Android app
            </p>
          </div>
        </div>
      </div>

      <div className="px-6 py-5 space-y-4">
        {!native ? (
          <div className="flex items-start gap-3 p-3 bg-blue-50 border border-blue-200 rounded-lg">
            <Printer className="h-5 w-5 text-blue-600 shrink-0 mt-0.5" />
            <div className="text-sm text-blue-800 space-y-1">
              <p className="font-medium">Thermal printer support is built into the BEEHIVE Android app (APK).</p>
              <p className="text-blue-700/80">
                In the browser / installed PWA, receipts and reports open the normal print dialog — you can print
                to a system printer or save as PDF. Install the Android APK and open this page there to pair a
                receipt printer.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Current default printer */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {defaultPrinter ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-green-100 text-green-800 text-sm font-medium">
                  <CheckCircle className="h-4 w-4" />
                  Default: {defaultPrinter.name}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-sm font-medium">
                  <AlertTriangle className="h-4 w-4" />
                  No printer configured yet
                </span>
              )}
              {defaultPrinter && (
                <span className="text-xs text-gray-500">
                  {ADAPTER_LABEL[defaultPrinter.adapter] || defaultPrinter.adapter} ·{' '}
                  {TRANSPORT_LABEL[defaultPrinter.transport] || defaultPrinter.transport}
                  {defaultPrinter.capabilities?.paperWidthMm
                    ? ` · ${defaultPrinter.capabilities.paperWidthMm}mm`
                    : ''}
                  {defaultPrinter.address ? ` · ${defaultPrinter.address}` : ''}
                </span>
              )}
            </div>

            {loadError && (
              <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{loadError}</span>
              </div>
            )}

            {/* Paper width */}
            <div className="grid gap-3 sm:grid-cols-2 items-end">
              <div>
                <label htmlFor="printerPaperWidth" className="block text-sm font-medium text-gray-700 mb-1">
                  Receipt paper width
                </label>
                <select
                  id="printerPaperWidth"
                  value={paperWidth}
                  onChange={(e) => handlePaperWidth(Number(e.target.value) === 80 ? 80 : 58)}
                  className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  <option value={58}>58 mm (32 characters) — default</option>
                  <option value={80}>80 mm (48 characters)</option>
                </select>
                <p className="text-xs text-gray-500 mt-1">
                  The BEEHIVE receipt layout is designed for 58 mm paper. Choose 80 mm if your printer uses 80 mm
                  rolls.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                <button
                  type="button"
                  id="printerScanBtn"
                  onClick={handleScan}
                  disabled={scanning}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-orange-500 text-white text-sm font-medium hover:bg-orange-600 disabled:opacity-50"
                >
                  {scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  {scanning ? 'Searching...' : 'Find Printers'}
                </button>
                <button
                  type="button"
                  id="printerTestBtn"
                  onClick={handleTest}
                  disabled={testing || !defaultPrinter}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-100 text-amber-900 hover:bg-amber-200 text-sm font-medium disabled:opacity-50"
                >
                  {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
                  Test Print
                </button>
              </div>
            </div>

            {/* Saved printers */}
            {savedPrinters.length > 0 && (
              <div>
                <h3 className="text-sm font-medium text-gray-700 mb-2">Saved printers</h3>
                <div className="space-y-2">
                  {savedPrinters.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-3 p-3 border border-gray-200 rounded-lg bg-gray-50/60"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-gray-500">{transportIcon(p.transport)}</span>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-gray-900 truncate">
                            {p.name}
                            {p.isDefault && (
                              <span className="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-green-100 text-green-800">
                                Default
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-gray-500 truncate">
                            {ADAPTER_LABEL[p.adapter] || p.adapter} ·{' '}
                            {TRANSPORT_LABEL[p.transport] || p.transport}
                            {p.capabilities?.paperWidthMm ? ` · ${p.capabilities.paperWidthMm}mm` : ''}
                            {p.address ? ` · ${p.address}` : ''}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemove(p)}
                        disabled={removingId === p.id}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 text-xs font-medium disabled:opacity-50 shrink-0"
                      >
                        {removingId === p.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Discovered printers */}
            {discovered.length > 0 && (
              <div>
                <h3 className="text-sm font-medium text-gray-700 mb-2">
                  Printers found ({discovered.length})
                </h3>
                <div className="space-y-2">
                  {discovered.map((p) => {
                    const connecting = connectingId === p.id
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-3 p-3 border border-gray-200 rounded-lg"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-gray-500">{transportIcon(p.transport)}</span>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-gray-900 truncate">
                              {p.name}
                              {p.isSdk && (
                                <span className="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                                  {ADAPTER_LABEL[p.adapter] || p.adapter}
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-gray-500 truncate">
                              {ADAPTER_LABEL[p.adapter] || p.adapter} ·{' '}
                              {TRANSPORT_LABEL[p.transport] || p.transport} · {p.address}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleConnect(p)}
                          disabled={!!connectingId}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-100 text-orange-900 hover:bg-orange-200 text-xs font-medium disabled:opacity-50 shrink-0"
                        >
                          {connecting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CheckCircle className="h-3.5 w-3.5" />
                          )}
                          {connecting ? 'Connecting...' : 'Connect & Use'}
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            <ol className="list-decimal ml-5 space-y-1.5 text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-lg p-4">
              <li>Switch the thermal printer on (and pair it in Android Bluetooth settings if it is Bluetooth).</li>
              <li>
                Tap <span className="font-medium">Find Printers</span> and <span className="font-medium">Connect &amp; Use</span>{' '}
                next to your printer — it becomes the default.
              </li>
              <li>
                Tap <span className="font-medium">Test Print</span> to check it. Receipts, kitchen copies, merged and
                combined bills will then print automatically from POS, Orders and Sales.
              </li>
            </ol>

            <p className="text-xs text-gray-500">
              Supported: ESC/POS thermal receipt printers over Bluetooth, Bluetooth LE, Wi-Fi / Ethernet (TCP 9100)
              or USB. Epson, Star, Brother and Zebra printers also work through their native brand SDKs when
              available. Wi-Fi printers must be on the same network as the tablet/phone.
            </p>
          </>
        )}
      </div>
    </div>
  )
}
