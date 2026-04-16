import { useState, useCallback, useEffect } from 'react';

export interface ToastData {
  id: string;
  title: string;
  description?: string;
  variant?: 'default' | 'success' | 'destructive' | 'warning';
  duration?: number;
}

let toastListeners: Array<(toast: ToastData) => void> = [];
let idCounter = 0;

export function toast(data: Omit<ToastData, 'id'>) {
  const t: ToastData = { ...data, id: `toast-${Date.now()}-${++idCounter}` };
  toastListeners.forEach(fn => fn(t));
  return t;
}

export function useToast() {
  const [toasts, setToasts] = useState<ToastData[]>([]);

  const addToast = useCallback((t: ToastData) => {
    setToasts(prev => [...prev, t]);
  }, []);

  const dismiss = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  // Register/unregister listener on mount/unmount
  useEffect(() => {
    toastListeners.push(addToast);
    return () => {
      toastListeners = toastListeners.filter(fn => fn !== addToast);
    };
  }, [addToast]);

  return { toasts, dismiss, toast };
}
