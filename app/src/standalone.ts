/** The phone edition without a computer comes later. Until then nothing answers here, and the page always talks to the engine. */
import type { Msg } from './api'

export const STANDALONE_BASE = 'standalone://api'
let studioUrl: (path: string) => string = () => ''
export const setStudioUrl = (f: (path: string) => string) => { studioUrl = f }
export const getStandaloneMediaUrl = (path: string) => studioUrl(path)
export const loadStandaloneHistory = (): Msg[] => []
export const standaloneApi = async <T = any>(_path: string, _opts: RequestInit = {}): Promise<T> => { throw new Error('This needs Fulato Studio on a computer.') }
