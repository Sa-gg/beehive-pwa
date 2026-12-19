// ============================================================================
// Local order event bus — replaces the backend SSE endpoint.
// Notifies subscribers in this tab and broadcasts to other open tabs so
// notifications keep working when two tabs of the PWA are open.
// ============================================================================

export type LocalOrderEventType = 'NEW_ORDER' | 'ORDER_UPDATE';
export type OrderEventListener = (type: LocalOrderEventType, order: any) => void;

const ORDER_EVENT_CHANNEL = 'beehive-order-events';
const listeners = new Set<OrderEventListener>();
let channel: BroadcastChannel | null = null;
let channelReady = false;

function ensureChannel(): void {
  if (channelReady) return;
  channelReady = true;
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    channel = new BroadcastChannel(ORDER_EVENT_CHANNEL);
    channel.onmessage = (event: MessageEvent) => {
      const msg = event.data;
      if (msg && msg.type === 'order-event') {
        dispatch(msg.event as LocalOrderEventType, msg.order);
      }
    };
  } catch {
    channel = null;
  }
}

function dispatch(type: LocalOrderEventType, order: any): void {
  listeners.forEach((listener) => {
    try {
      listener(type, order);
    } catch (err) {
      console.error('[local-events] listener failed:', err);
    }
  });
}

export function subscribeOrderEvents(listener: OrderEventListener): () => void {
  ensureChannel();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitOrderEvent(type: LocalOrderEventType, order: any): void {
  ensureChannel();
  dispatch(type, order);
  try {
    channel?.postMessage({ type: 'order-event', event: type, order });
  } catch {
    // ignore clone errors
  }
}
