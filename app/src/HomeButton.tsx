import { ArrowLeft, Home } from 'lucide-react'

/** The one way back to the home screen: the same house in the same corner of every section. */
export function HomeButton({ onClick, title = 'Back to Home (Esc)' }: { onClick: () => void; title?: string }) {
  return <button type="button" className="home-btn" onClick={onClick} title={title} aria-label="Home">
    <span className="home-ic"><Home size={16} strokeWidth={2} /></span><span className="home-tx">Home</span></button>
}

/** One step back inside a section, beside the house. */
export function BackTo({ onClick, label, title }: { onClick: () => void; label: string; title?: string }) {
  return <button type="button" className="home-step" onClick={onClick} title={title || `Back to ${label}`} aria-label={`Back to ${label}`}>
    <ArrowLeft size={15} /><span className="home-tx">{label}</span></button>
}
