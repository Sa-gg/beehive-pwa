// ============================================================================
// Native thermal printer integration (Capacitor Android app).
//
// Uses `@delicity/capacitor-thermal-printer` (ESC/POS + brand SDKs, Bluetooth /
// Wi-Fi / USB / BLE discovery). All plugin calls are dynamically imported so the
// web/PWA bundle is unaffected and the browser keeps using the print dialog.
// ============================================================================

import { Capacitor } from '@capacitor/core'
import type {
  DiscoveredPrinter,
  PrinterProfile,
  PrintItem,
  PrintTextOptions,
} from '@delicity/capacitor-thermal-printer'
import { buildPrinterTestItems, receiptColumnsForPaper } from '../shared/utils/receiptPrintItems'

export type PaperWidthMm = 58 | 80

const PAPER_WIDTH_KEY = 'beehive.printer.paperWidth'

/** True when running inside the Capacitor Android/iOS shell (not the PWA). */
export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

export function getPaperWidthSetting(): PaperWidthMm {
  try {
    const raw = localStorage.getItem(PAPER_WIDTH_KEY)
    if (raw === '80') return 80
  } catch {
    /* ignore */
  }
  return 58
}

export function setPaperWidthSetting(width: PaperWidthMm): void {
  try {
    localStorage.setItem(PAPER_WIDTH_KEY, String(width))
  } catch {
    /* ignore */
  }
}

async function getPlugin() {
  const mod = await import('@delicity/capacitor-thermal-printer')
  return mod.ThermalPrinter
}

export interface NativePrinterState {
  defaultPrinter: PrinterProfile | null
  savedPrinters: PrinterProfile[]
}

/** Load the saved printers + current default printer from the plugin. */
export async function getNativePrinterState(): Promise<NativePrinterState> {
  if (!isNativeApp()) return { defaultPrinter: null, savedPrinters: [] }
  const printer = await getPlugin()
  const [def, saved] = await Promise.all([printer.getDefaultPrinter(), printer.getSavedPrinters()])
  return {
    defaultPrinter: def.profile || null,
    savedPrinters: saved.profiles || [],
  }
}

/** Ask for runtime permissions (Bluetooth on Android 12+) and scan for printers. */
export async function discoverNativePrinters(timeoutMs = 8000): Promise<DiscoveredPrinter[]> {
  const printer = await getPlugin()
  try {
    await printer.requestPermissions()
  } catch {
    /* network/USB printers still work without Bluetooth permission */
  }
  const result = await printer.discoverPrinters({ timeoutMs })
  return result.printers || []
}

export interface ConnectPrinterOutcome {
  connected: boolean
  printerId: string
  adapter?: string
  paperWidthMm?: number | null
  error?: string
}

/** Connect to a discovered printer and persist it as the default on success. */
export async function connectNativePrinter(
  printerId: string,
  paperWidthMm: PaperWidthMm = getPaperWidthSetting(),
): Promise<ConnectPrinterOutcome> {
  const printer = await getPlugin()
  try {
    const res = await printer.connectPrinter({
      printerId,
      timeoutMs: 15000,
      paperWidthMm,
      setAsDefault: true,
    })
    return {
      connected: !!res.connected,
      printerId: res.printerId || printerId,
      adapter: res.adapter,
      paperWidthMm: res.paper?.widthMm ?? paperWidthMm,
      error: res.connected ? undefined : 'Could not connect to the printer',
    }
  } catch (err: any) {
    return {
      connected: false,
      printerId,
      error: friendlyPrinterError(err),
    }
  }
}

export async function removeNativePrinter(printerId: string): Promise<void> {
  const printer = await getPlugin()
  await printer.removePrinter({ printerId })
}

export async function disconnectNativePrinter(printerId: string): Promise<void> {
  const printer = await getPlugin()
  try {
    await printer.disconnectPrinter({ printerId })
  } catch {
    /* ignore */
  }
}

export type ThermalPrintOutcome =
  | { ok: true; printerName?: string }
  | { ok: false; reason: 'not-native' | 'no-printer' | 'error'; error?: string }

/**
 * Print ESC/POS text items on the default (or given) printer.
 * Returns `{ ok: false, reason: 'not-native' }` on the web so callers can fall back.
 */
export async function printThermalItems(
  items: PrintItem[],
  opts: { printerId?: string; paperWidthMm?: PaperWidthMm } = {},
): Promise<ThermalPrintOutcome> {
  if (!isNativeApp()) return { ok: false, reason: 'not-native' }

  let printer: Awaited<ReturnType<typeof getPlugin>>
  try {
    printer = await getPlugin()
  } catch (err: any) {
    return { ok: false, reason: 'error', error: friendlyPrinterError(err) }
  }

  try {
    let profile: PrinterProfile | null = null
    if (!opts.printerId) {
      const def = await printer.getDefaultPrinter()
      profile = def.profile || null
      if (!profile) return { ok: false, reason: 'no-printer' }
    }

    const paperWidthMm =
      opts.paperWidthMm ||
      (profile?.capabilities?.paperWidthMm as PaperWidthMm | undefined) ||
      getPaperWidthSetting()

    const options: PrintTextOptions = {
      printerId: opts.printerId,
      items,
      paperWidthMm,
      autoReconnect: true,
      timeoutMs: 20000,
      encoding: 'WPC1252',
    }
    const result = await printer.printText(options)
    if (result && result.success === false) {
      return { ok: false, reason: 'error', error: 'The printer did not confirm the print job' }
    }
    return { ok: true, printerName: profile?.name }
  } catch (err: any) {
    return { ok: false, reason: 'error', error: friendlyPrinterError(err) }
  }
}

/** Print a small test page on the default printer. */
export async function printNativeTestPage(): Promise<ThermalPrintOutcome> {
  const width = getPaperWidthSetting()
  const printer = await getPlugin().catch(() => null)
  let name = 'Default printer'
  try {
    const def = await printer?.getDefaultPrinter()
    if (def?.profile?.name) name = def.profile.name
  } catch {
    /* ignore */
  }
  const items = buildPrinterTestItems(name, receiptColumnsForPaper(width))
  return printThermalItems(items, { paperWidthMm: width })
}

/** Turn plugin errors (PrinterError / Capacitor errors) into a readable message. */
export function friendlyPrinterError(err: any): string {
  const code = String(err?.code || '')
  const message = String(err?.message || err || '')
  const map: Record<string, string> = {
    PAPER_EMPTY: 'The printer is out of paper',
    COVER_OPEN: 'The printer cover is open',
    PAPER_NEAR_END: 'Printer paper is almost empty',
    OFFLINE: 'The printer is offline',
    NOT_CONNECTED: 'Printer not connected — open Settings → Receipt Printer',
    TIMEOUT: 'The printer did not respond — check it is switched on and nearby',
    PERMISSION_DENIED: 'Bluetooth permission is required to use the printer',
    BLUETOOTH_DISABLED: 'Bluetooth is switched off — turn it on and try again',
    UNSUPPORTED: 'This printer does not support ESC/POS text printing',
  }
  for (const key of Object.keys(map)) {
    if (code.toUpperCase().includes(key) || message.toUpperCase().includes(key)) return map[key]
  }
  return message || 'Printer error'
}
