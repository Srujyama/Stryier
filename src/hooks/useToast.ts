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

function emit(data: Omit<ToastData, 'id'>): ToastData {
  const t: ToastData = { ...data, id: `toast-${Date.now()}-${++idCounter}` };
  toastListeners.forEach(fn => fn(t));
  return t;
}

type ToastFn = ((data: Omit<ToastData, 'id'>) => ToastData) & {
  success: (title: string, description?: string) => ToastData;
  error: (title: string, description?: string) => ToastData;
  warning: (title: string, description?: string) => ToastData;
  info: (title: string, description?: string) => ToastData;
};

// Sonner-style helpers: toast.success("Saved") / toast.error("Bad").
// The base call (toast({title, description, variant})) keeps working.
export const toast = emit as ToastFn;
toast.success = (title, description) => emit({ title, description, variant: 'success' });
toast.error   = (title, description) => emit({ title, description, variant: 'destructive' });
toast.warning = (title, description) => emit({ title, description, variant: 'warning' });
toast.info    = (title, description) => emit({ title, description, variant: 'default' });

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
