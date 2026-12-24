/** The open editor, always as it is now: for tools that go on while the film changes. */
import { create } from 'zustand'
let E: any = null
export const setLive = (e: any) => { E = e }
export const live = () => E
/** The film is shown on a phone: where, and whether the sharper picture is wanted. */
export const useShare = create<{ links: string[] | null }>(() => ({ links: null }))
