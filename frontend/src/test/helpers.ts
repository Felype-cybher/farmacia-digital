export interface BuilderResponse<T> {
  data: T | null
  error: unknown
  count?: number | null
}

export interface BuilderOptions<T> {
  data?: T | null
  error?: unknown
  count?: number | null
  reject?: () => unknown
  promise?: Promise<BuilderResponse<T>>
}

export const makeBuilder = <T>(options: BuilderOptions<T> = {}) => {
  const calls: Record<string, unknown[][]> = {}
  const record = (method: string, args: unknown[]) => {
    calls[method] ??= []
    calls[method].push(args)
  }
  const builder: Record<string, unknown> & PromiseLike<BuilderResponse<T>> = {
    select: (...args: unknown[]) => (record('select', args), builder),
    eq: (...args: unknown[]) => (record('eq', args), builder),
    order: (...args: unknown[]) => (record('order', args), builder),
    limit: (...args: unknown[]) => (record('limit', args), builder),
    not: (...args: unknown[]) => (record('not', args), builder),
    or: (...args: unknown[]) => (record('or', args), builder),
    gte: (...args: unknown[]) => (record('gte', args), builder),
    lte: (...args: unknown[]) => (record('lte', args), builder),
    lt: (...args: unknown[]) => (record('lt', args), builder),
    then: <TResult1 = BuilderResponse<T>, TResult2 = never>(
      onfulfilled?: ((value: BuilderResponse<T>) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ): PromiseLike<TResult1 | TResult2> => {
      const response = options.promise
        ?? (options.reject
          ? Promise.reject(options.reject())
          : Promise.resolve({
              data: options.data ?? null,
              error: options.error ?? null,
              count: options.count,
            }))
      return response.then(onfulfilled ?? undefined, onrejected ?? undefined)
    },
  }

  return { builder, calls }
}

export const deferred = <T>() => {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}
