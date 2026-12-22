// ============================================================================
// ESC/POS text receipt builders (for the Android Capacitor app's thermal
// printer plugin). Pure functions — no DOM/plugin runtime import — so they can
// be unit-tested in Node and reused by the native print helper.
//
// Paper widths: 58mm ≈ 32 columns, 80mm ≈ 48 columns (Font A, 203 dpi).
// Only Windows-1252 safe characters are emitted (₱ -> "PHP ").
// ============================================================================

import type { PrintItem, TextStyle } from '@delicity/capacitor-thermal-printer'
import {
  formatOrderNumber,
  type LinkedOrdersReceiptData,
  type MergedReceiptData,
  type ReceiptData,
  type ReceiptItem,
} from './receiptTemplate'

export const RECEIPT_COLUMNS_58 = 32
export const RECEIPT_COLUMNS_80 = 48

/** Columns for a paper width in mm (58 -> 32, otherwise 48). */
export const receiptColumnsForPaper = (paperWidthMm?: number | null): number =>
  paperWidthMm === 58 ? RECEIPT_COLUMNS_58 : RECEIPT_COLUMNS_80

/**
 * Make text safe for ESC/POS code page WPC1252:
 * peso sign -> "PHP ", emoji / unsupported symbols dropped, whitespace collapsed.
 */
export const sanitizePrintText = (value: unknown): string =>
  String(value ?? '')
    .replace(/₱/g, 'PHP ')
    .replace(/[×]/g, 'x')
    .replace(/[—–]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** Word-wrap text to a maximum number of columns. */
export function wrapPrintText(text: string, width: number): string[] {
  const safeWidth = Math.max(4, Math.floor(width))
  const words = sanitizePrintText(text).split(' ').filter(Boolean)
  const lines: string[] = []
  let line = ''
  const push = () => {
    if (line) {
      lines.push(line)
      line = ''
    }
  }
  for (const word of words) {
    if (word.length > safeWidth) {
      push()
      for (let i = 0; i < word.length; i += safeWidth) {
        const part = word.slice(i, i + safeWidth)
        if (part.length === safeWidth) lines.push(part)
        else line = part
      }
      continue
    }
    if (!line) line = word
    else if (line.length + 1 + word.length <= safeWidth) line += ' ' + word
    else {
      push()
      line = word
    }
  }
  push()
  return lines.length ? lines : ['']
}

/**
 * Left label + right-aligned value within `cols` columns. Long labels wrap onto
 * continuation lines; the value sits on the last line.
 */
export function twoColumnLines(left: string, right: string, cols: number): string[] {
  const safeRight = sanitizePrintText(right)
  const width = Math.max(16, cols)
  const labelWidth = Math.max(8, width - safeRight.length - 1)
  const wrapped = wrapPrintText(left, labelWidth)
  return wrapped.map((line, idx) => {
    if (idx < wrapped.length - 1) return line
    const pad = Math.max(1, width - line.length - safeRight.length)
    return line + ' '.repeat(pad) + safeRight
  })
}

const formatMoney = (amount: number): string =>
  'PHP ' + (Number.isFinite(amount) ? amount : 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

const getOrderTypeDisplay = (orderType?: string): string => {
  switch (orderType) {
    case 'DINE_IN':
      return 'Dine In'
    case 'TAKEOUT':
      return 'Takeout'
    case 'DELIVERY':
      return 'Delivery'
    default:
      return orderType || 'N/A'
  }
}

/** Simple writer that accumulates PrintItems. */
class ReceiptWriter {
  items: PrintItem[] = []
  cols: number
  constructor(cols: number) {
    this.cols = cols
  }

  text(value: string, style?: TextStyle) {
    const safe = sanitizePrintText(value)
    if (!safe) return
    this.items.push({ type: 'text', value: safe, style })
  }

  row(left: string, right: string, style?: TextStyle) {
    for (const line of twoColumnLines(left, right, this.cols)) {
      this.items.push({ type: 'text', value: line, style })
    }
  }

  wrapped(value: string, style?: TextStyle) {
    for (const line of wrapPrintText(value, this.cols)) {
      this.items.push({ type: 'text', value: line, style })
    }
  }

  divider(char = '-') {
    this.items.push({ type: 'divider', char })
  }

  feed(lines = 1) {
    this.items.push({ type: 'feed', lines })
  }

  cut() {
    this.items.push({ type: 'feed', lines: 2 })
    this.items.push({ type: 'cut', mode: 'partial' })
  }
}

const writeHeader = (w: ReceiptWriter) => {
  w.text('BEEHIVE', { align: 'center', bold: true, widthMultiplier: 2, heightMultiplier: 2 })
  w.text('Cafe & Restaurant', { align: 'center', bold: true })
  w.divider('-')
}

const writeItemLines = (w: ReceiptWriter, item: ReceiptItem) => {
  const variant = item.variantName ? ` (${item.variantName})` : ''
  const amount = item.subtotal ?? item.price * item.quantity
  w.row(`${item.quantity}x ${item.name}${variant}`, formatMoney(amount))
  if (item.addons && item.addons.length > 0) {
    for (const addon of item.addons) {
      w.row(
        `+ ${addon.addonName}${addon.quantity > 1 ? ` x${addon.quantity}` : ''}`,
        formatMoney(addon.subtotal),
      )
    }
  }
  if (item.notes) {
    for (const line of wrapPrintText(`Note: ${item.notes}`, w.cols - 2)) {
      w.items.push({ type: 'text', value: ` ${line}` })
    }
  }
}

const writeFooter = (w: ReceiptWriter) => {
  w.divider('-')
  w.text('Thank you for dining with us!', { align: 'center', bold: true })
  w.text('Please come again!', { align: 'center' })
  w.text('FB: BEEHIVECAFEANDRESTO', { align: 'center' })
  w.cut()
}

/** Standard customer receipt. */
export function buildReceiptPrintItems(
  data: ReceiptData,
  columns: number = RECEIPT_COLUMNS_58,
): PrintItem[] {
  const w = new ReceiptWriter(columns)
  const createdDate = data.createdAt ? new Date(data.createdAt) : new Date()
  const activeItems = data.items.filter((item) => item.status !== 'VOIDED')
  const itemsTotal = activeItems.reduce(
    (sum, item) => sum + (item.subtotal || item.price * item.quantity),
    0,
  )
  const tax = data.tax ?? itemsTotal * (12 / 112)
  const subtotal = data.subtotal ?? itemsTotal - tax
  const deliveryFee = data.deliveryFee || 0
  const serviceFee = data.serviceFee || 0
  const discountAmount = data.discountAmount || 0
  const finalTotal = data.totalAmount || itemsTotal + deliveryFee + serviceFee - discountAmount

  writeHeader(w)

  w.row('Order:', formatOrderNumber(data.orderNumber))
  w.row('Date:', createdDate.toLocaleDateString())
  w.row('Time:', createdDate.toLocaleTimeString())
  if (data.customerName) w.row('Customer:', data.customerName)
  if (data.tableNumber) w.row('Table:', data.tableNumber)
  w.row('Type:', getOrderTypeDisplay(data.orderType))
  if (data.paymentMethod) w.row('Payment:', data.paymentMethod)
  if (data.paymentStatus) w.row('Status:', data.paymentStatus)

  w.divider('-')
  w.row('Item', 'Amount', { bold: true })
  for (const item of activeItems) writeItemLines(w, item)
  w.divider('-')

  w.row('Subtotal:', formatMoney(subtotal))
  w.row('VAT (12%):', formatMoney(tax))
  if (deliveryFee > 0) w.row('Delivery Fee:', formatMoney(deliveryFee))
  if (serviceFee > 0) w.row('Service Fee:', formatMoney(serviceFee))
  if (discountAmount > 0) w.row('Discount:', `-${formatMoney(discountAmount)}`)
  w.divider('=')
  w.row('TOTAL:', formatMoney(finalTotal), { bold: true })
  if (data.cashReceived && data.cashReceived > 0) {
    w.divider('-')
    w.row('Cash:', formatMoney(data.cashReceived))
    w.row('Change:', formatMoney(data.changeAmount || 0))
  }

  writeFooter(w)
  return w.items
}

/** Merged receipt (several orders paid together). */
export function buildMergedReceiptPrintItems(
  data: MergedReceiptData,
  columns: number = RECEIPT_COLUMNS_58,
): PrintItem[] {
  const w = new ReceiptWriter(columns)
  const activeItems = data.items.filter((item) => item.status !== 'VOIDED')
  const tax = data.tax ?? data.totalAmount * (12 / 112)
  const subtotal = data.subtotal ?? data.totalAmount - tax

  writeHeader(w)
  w.text('MERGED RECEIPT', { align: 'center', bold: true })
  w.wrapped(`Orders: ${data.orderNumbers.map((n) => formatOrderNumber(n)).join(' + ')}`, {
    align: 'center',
  })
  w.divider('-')

  w.row('Date:', new Date().toLocaleDateString())
  w.row('Time:', new Date().toLocaleTimeString())
  if (data.customerName) w.row('Customer:', data.customerName)
  if (data.tableNumber) w.row('Table:', data.tableNumber)
  w.row('Type:', getOrderTypeDisplay(data.orderType))
  if (data.paymentMethod) w.row('Payment:', data.paymentMethod)

  w.divider('-')
  w.row('Item', 'Amount', { bold: true })
  for (const item of activeItems) writeItemLines(w, item)
  w.divider('-')

  w.row('Subtotal:', formatMoney(subtotal))
  w.row('VAT (12%):', formatMoney(tax))
  w.divider('=')
  w.row('TOTAL:', formatMoney(data.totalAmount), { bold: true })

  writeFooter(w)
  return w.items
}

/** Combined bill for linked orders. */
export function buildLinkedOrdersReceiptPrintItems(
  data: LinkedOrdersReceiptData,
  columns: number = RECEIPT_COLUMNS_58,
): PrintItem[] {
  const w = new ReceiptWriter(columns)

  writeHeader(w)
  w.text('COMBINED BILL', { align: 'center', bold: true })
  w.row('Customer:', data.parentOrder.customerName || 'Guest')
  if (data.parentOrder.tableNumber) w.row('Table:', data.parentOrder.tableNumber)
  w.row('Date:', new Date().toLocaleDateString())
  w.divider('-')

  data.orders.forEach((order, idx) => {
    w.text(`Order ${idx + 1}: ${formatOrderNumber(order.orderNumber)}`, { bold: true })
    const activeItems = order.items.filter((item) => item.status !== 'VOIDED')
    for (const item of activeItems) {
      w.row(`${item.name} x${item.quantity}`, formatMoney(item.subtotal || item.price * item.quantity))
    }
    w.row('Order Total:', formatMoney(order.totalAmount), { bold: true })
    w.divider('-')
  })

  w.row('Subtotal:', formatMoney(data.combinedSubtotal))
  w.row('VAT (12% incl):', formatMoney(data.combinedTax))
  w.divider('=')
  w.row('GRAND TOTAL:', formatMoney(data.combinedTotal), { bold: true })

  writeFooter(w)
  return w.items
}

/** Kitchen copy (no prices). */
export function buildKitchenPrintItems(
  data: ReceiptData,
  columns: number = RECEIPT_COLUMNS_58,
): PrintItem[] {
  const w = new ReceiptWriter(columns)
  const createdDate = data.createdAt ? new Date(data.createdAt) : new Date()
  const activeItems = data.items.filter((item) => item.status !== 'VOIDED')

  w.text('KITCHEN COPY', {
    align: 'center',
    bold: true,
    widthMultiplier: columns >= 48 ? 3 : 2,
    heightMultiplier: 2,
  })
  w.divider('-')
  w.row('Order:', formatOrderNumber(data.orderNumber), { bold: true })
  w.row('Time:', createdDate.toLocaleTimeString())
  if (data.tableNumber) w.row('Table:', data.tableNumber)
  w.row('Type:', getOrderTypeDisplay(data.orderType))
  if (data.customerName) w.row('Customer:', data.customerName)
  w.divider('=')

  for (const item of activeItems) {
    const variant = item.variantName ? ` (${item.variantName})` : ''
    for (const line of wrapPrintText(`${item.quantity}x ${item.name}${variant}`, w.cols)) {
      w.items.push({ type: 'text', value: line, style: { bold: true } })
    }
    if (item.addons && item.addons.length > 0) {
      for (const addon of item.addons) {
        w.wrapped(`+ ${addon.addonName}${addon.quantity > 1 ? ` x${addon.quantity}` : ''}`)
      }
    }
    if (item.notes) {
      for (const line of wrapPrintText(`NOTE: ${item.notes}`, w.cols - 2)) {
        w.items.push({ type: 'text', value: ` ${line}`, style: { bold: true } })
      }
    }
  }

  w.cut()
  return w.items
}

/** Simple test page for the printer settings screen. */
export function buildPrinterTestItems(
  printerName: string,
  columns: number = RECEIPT_COLUMNS_58,
): PrintItem[] {
  const w = new ReceiptWriter(columns)
  w.text('BEEHIVE', { align: 'center', bold: true, widthMultiplier: 2, heightMultiplier: 2 })
  w.text('Printer test', { align: 'center', bold: true })
  w.divider('-')
  w.wrapped(`Printer: ${printerName || 'Default'}`)
  w.row('Date:', new Date().toLocaleDateString())
  w.row('Time:', new Date().toLocaleTimeString())
  w.divider('-')
  w.text('If you can read this, printing works!', { align: 'center' })
  w.cut()
  return w.items
}
