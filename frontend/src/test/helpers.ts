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

  const getResponse = () => options.promise
    ?? (options.reject
      ? Promise.reject(options.reject())
      : Promise.resolve({
          data: options.data ?? null,
          error: options.error ?? null,
          count: options.count,
        }))

  const target = {
    select: (...args: unknown[]) => (record('select', args), proxy),
    eq: (...args: unknown[]) => (record('eq', args), proxy),
    order: (...args: unknown[]) => (record('order', args), proxy),
    limit: (...args: unknown[]) => (record('limit', args), proxy),
    not: (...args: unknown[]) => (record('not', args), proxy),
    or: (...args: unknown[]) => (record('or', args), proxy),
    gte: (...args: unknown[]) => (record('gte', args), proxy),
    lte: (...args: unknown[]) => (record('lte', args), proxy),
    lt: (...args: unknown[]) => (record('lt', args), proxy),
  }

  const proxy = new Proxy(target, {
    get(t, prop, receiver) {
      if (prop === 'then') {
        const response = getResponse()
        return response.then.bind(response)
      }
      return Reflect.get(t, prop, receiver)
    },
  }) as unknown as Record<string, unknown> & PromiseLike<BuilderResponse<T>>

  return { builder: proxy, calls }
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
