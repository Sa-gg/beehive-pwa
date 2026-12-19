import { useEffect, useRef, useState, useCallback } from 'react';
import { subscribeOrderEvents } from '../../local/events';

export type OrderEventType = 'NEW_ORDER' | 'ORDER_UPDATE' | 'CONNECTED';

export interface OrderEvent {
  type: OrderEventType;
  data: unknown;
}

interface UseOrderEventsOptions {
  type: 'cashier' | 'customer';
  deviceId?: string;
  onNewOrder?: (order: unknown) => void;
  onOrderUpdate?: (order: unknown) => void;
  onConnected?: (data: unknown) => void;
  enabled?: boolean;
}

/**
 * Subscribe to real-time order events.
 * Local-first replacement for the backend SSE stream: events are emitted by the
 * in-browser order service and mirrored across tabs with BroadcastChannel.
 */
export const useOrderEvents = ({
  type: clientType,
  onNewOrder,
  onOrderUpdate,
  onConnected,
  enabled = true
}: UseOrderEventsOptions) => {
  const [isConnected, setIsConnected] = useState(false);
  const [connectionError] = useState<string | null>(null);

  const onNewOrderRef = useRef(onNewOrder);
  const onOrderUpdateRef = useRef(onOrderUpdate);
  const onConnectedRef = useRef(onConnected);

  useEffect(() => {
    onNewOrderRef.current = onNewOrder;
    onOrderUpdateRef.current = onOrderUpdate;
    onConnectedRef.current = onConnected;
  }, [onNewOrder, onOrderUpdate, onConnected]);

  const disconnect = useCallback(() => {
    setIsConnected(false);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setIsConnected(false);
      return;
    }

    setIsConnected(true);
    onConnectedRef.current?.({ clientId: 'local', type: clientType });

    const unsubscribe = subscribeOrderEvents((eventType, order) => {
      if (eventType === 'NEW_ORDER') {
        onNewOrderRef.current?.(order);
      } else if (eventType === 'ORDER_UPDATE') {
        onOrderUpdateRef.current?.(order);
      }
    });

    return () => {
      unsubscribe();
      setIsConnected(false);
    };
  }, [enabled, clientType]);

  return {
    isConnected,
    connectionError,
    disconnect
  };
};
