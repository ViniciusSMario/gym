'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ptBR } from '../i18n';
import { ShapeiroApiError } from './api-client';

export interface ApiResource<T> {
  data: T | null;
  loading: boolean;
  error: ShapeiroApiError | null;
  reload: () => Promise<void>;
  setData: (next: T) => void;
}

/**
 * Carrega um recurso real da API com estados de carregamento e erro.
 * `deps` dispara nova carga (ex.: unidade ativa, atualização global).
 */
export function useApiResource<T>(
  loader: (signal?: AbortSignal) => Promise<T>,
  deps: readonly unknown[],
  enabled = true,
): ApiResource<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<ShapeiroApiError | null>(null);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const run = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const result = await loaderRef.current(signal);
      if (!signal?.aborted) setData(result);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (signal?.aborted) return;
      setError(
        err instanceof ShapeiroApiError
          ? err
          : new ShapeiroApiError({
              message: ptBR.errors.genericDescription,
              statusCode: 500,
              code: 'UNKNOWN_ERROR',
            }),
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void run(controller.signal);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, run, ...deps]);

  const reload = useCallback(() => run(), [run]);

  return { data, loading, error, reload, setData };
}
