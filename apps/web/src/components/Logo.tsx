export function Logo({ className = 'size-8' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" className="fill-indigo-600" />
      <path
        d="M11 14v-2a5 5 0 0 1 10 0v2"
        fill="none"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <rect x="8.5" y="14" width="15" height="11" rx="2.5" fill="#fff" />
      <circle cx="16" cy="19.5" r="1.8" className="fill-indigo-600" />
    </svg>
  );
}
