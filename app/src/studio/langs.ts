/** The languages of the studio: for listening, subtitles and translation. English first, the rest by name. */
export const LANGS: [string, string][] = [['en', 'English'], ['ar', 'Arabic'], ['bn', 'Bengali'], ['zh', 'Chinese'], ['fr', 'French'], ['de', 'German'], ['hi', 'Hindi'], ['id', 'Indonesian'],
  ['it', 'Italian'], ['ja', 'Japanese'], ['ko', 'Korean'], ['pt', 'Portuguese'], ['ru', 'Russian'], ['es', 'Spanish'], ['tr', 'Turkish'], ['ur', 'Urdu']]
/** The spoken language of a clip: found by itself, or told. */
export const spoken = (first: string): [string, string][] => [['auto', first], ...LANGS]
