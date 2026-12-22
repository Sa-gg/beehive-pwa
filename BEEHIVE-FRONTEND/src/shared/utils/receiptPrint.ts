// ============================================================================
// Receipt printing entry point used by POS / Orders / Sales.
// - PWA / browser: prints the HTML receipt through a hidden iframe (dialog).
// - Android app (Capacitor): sends ESC/POS text to the configured thermal
//   printer through the native plugin; falls back to nothing (no browser print
//   dialog in the WebView) and shows a helpful toast on failure.
// ============================================================================

import type { PrintItem } from '@delicity/capacitor-thermal-printer'
import { printWithIframe } from './printUtils'
import { getPaperWidthSetting, isNativeApp, printThermalItems } from '../../local/nativePrinter'
import { receiptColumnsForPaper } from './receiptPrintItems'
import { toast } from '../../presentation/components/common/ToastNotification'

/** Receipt column count for the configured paper width (58mm -> 32, 80mm -> 48). */
export function getReceiptColumns(): number {
  return receiptColumnsForPaper(getPaperWidthSetting())
}

/** True when receipts should be printed through the native thermal printer. */
export function usesNativePrinter(): boolean {
  return isNativeApp()
}

/**
 * Print a receipt: native thermal printer inside the Android app, hidden-iframe
 * browser print dialog on the web/PWA.
 */
export async function printReceipt(
  html: string,
  items: PrintItem[],
  _opts: { label?: string } = {},
): Promise<boolean> {
  if (!isNativeApp()) {
    printWithIframe(html)
    return true
  }

  const outcome = await printThermalItems(items)
  if (outcome.ok) return true

  if (outcome.reason === 'not-native') {
    printWithIframe(html)
    return true
  }
  if (outcome.reason === 'no-printer') {
    toast.warning(
      'No printer set up',
      'Open Settings → Receipt Printer to connect your thermal printer.',
    )
    return false
  }
  toast.error('Print Failed', outcome.error || 'Could not print to the thermal printer')
  return false
}
