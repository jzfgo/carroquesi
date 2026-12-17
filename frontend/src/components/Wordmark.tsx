import './Wordmark.css'

export function Wordmark() {
  return (
    <span className="wordmark" aria-label="CarroQueSí">
      <span className="wordmark__word">Carro</span>
      <span className="wordmark__word">Que</span>
      <span className="wordmark__word">Sí</span>
      <svg
        className="wordmark__tick"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 12 l5 5 L20 6" />
      </svg>
    </span>
  )
}
