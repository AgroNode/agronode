export function LogoMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 28 32" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 31V9M14 24c-7 0-11-4-11-10C3 8 8 3 14 1c6 2 11 7 11 13 0 6-4 10-11 10M14 20l-5-4M14 15l5-4" />
      <circle cx="8" cy="15" r="1.6" />
      <circle cx="20" cy="10" r="1.6" />
    </svg>
  )
}

export function Wordmark() {
  return <><span className="wordmark-agro">Agro</span>Node</>
}
