export function createEventBus(options = {}) {
  const listeners = new Map();
  const onError = typeof options.onError === 'function' ? options.onError : null;

  const isValidEvent = (event) => typeof event === 'string' && event.length > 0;

  const add = (event, handler, once) => {
    if (!isValidEvent(event) || typeof handler !== 'function') {
      return () => {};
    }
    let bucket = listeners.get(event);
    if (!bucket) {
      bucket = new Map();
      listeners.set(event, bucket);
    }
    bucket.set(handler, { once: Boolean(once) });
    return () => off(event, handler);
  };

  const on = (event, handler) => add(event, handler, false);

  const once = (event, handler) => add(event, handler, true);

  const off = (event, handler) => {
    if (!isValidEvent(event)) return;
    const bucket = listeners.get(event);
    if (!bucket) return;
    if (handler === undefined) {
      bucket.clear();
      listeners.delete(event);
      return;
    }
    bucket.delete(handler);
    if (bucket.size === 0) {
      listeners.delete(event);
    }
  };

  const emit = (event, ...args) => {
    if (!isValidEvent(event)) return 0;
    const bucket = listeners.get(event);
    if (!bucket || bucket.size === 0) return 0;
    const entries = Array.from(bucket.entries());
    let called = 0;
    for (const [handler, meta] of entries) {
      if (!bucket.has(handler)) continue;
      if (meta.once) {
        bucket.delete(handler);
        if (bucket.size === 0) {
          listeners.delete(event);
        }
      }
      called += 1;
      try {
        handler(...args);
      } catch (error) {
        if (onError) {
          try {
            onError(error, event);
          } catch {}
        } else if (typeof console !== 'undefined' && typeof console.error === 'function') {
          console.error(`[EventBus] Error in "${event}" listener:`, error);
        }
      }
    }
    return called;
  };

  const clear = (event) => {
    if (event === undefined) {
      for (const bucket of listeners.values()) {
        bucket.clear();
      }
      listeners.clear();
      return;
    }
    if (!isValidEvent(event)) return;
    const bucket = listeners.get(event);
    if (!bucket) return;
    bucket.clear();
    listeners.delete(event);
  };

  const listenerCount = (event) => {
    if (event !== undefined) {
      const bucket = listeners.get(event);
      return bucket ? bucket.size : 0;
    }
    let total = 0;
    for (const bucket of listeners.values()) {
      total += bucket.size;
    }
    return total;
  };

  return Object.freeze({
    on,
    once,
    off,
    emit,
    clear,
    listenerCount
  });
}

export const eventBus = createEventBus();

export const { on, once, off, emit, clear, listenerCount } = eventBus;

export default eventBus;
