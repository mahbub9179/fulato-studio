import { lazy, Suspense, type ComponentType, type ReactNode } from 'react'

/** A part of the page that is loaded when it is first shown, so the start stays small. */
export function later<P extends object>(get: () => Promise<any>, name = 'default', wait: ReactNode = null): ComponentType<P> {
  const Part = lazy(async () => ({ default: (await get())[name] as ComponentType<any> }))
  return (x: P) => <Suspense fallback={wait}><Part {...x} /></Suspense>
}
