export function BrandMark({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg
      aria-hidden='true'
      className={className}
      fill='none'
      viewBox='0 0 32 32'
      xmlns='http://www.w3.org/2000/svg'
    >
      <rect
        fill='#18181b'
        height='30'
        rx='8'
        stroke='#2a2a32'
        strokeWidth='1.5'
        width='30'
        x='1'
        y='1'
      />
      <path
        d='M16 5.5L24.5 8.8V15.3C24.5 20.6 20.9 24.8 16 26.5C11.1 24.8 7.5 20.6 7.5 15.3V8.8L16 5.5Z'
        stroke='#e5484d'
        strokeLinejoin='round'
        strokeWidth='1.65'
      />
      <rect
        height='6.5'
        rx='1.2'
        stroke='#e5484d'
        strokeWidth='1.5'
        width='9.5'
        x='11.25'
        y='10.5'
      />
      <path
        d='M11.75 11.25L16 14.5L20.25 11.25'
        stroke='#e5484d'
        strokeLinecap='round'
        strokeLinejoin='round'
        strokeWidth='1.4'
      />
      <path
        d='M16 17V22M16 19.5H18.2M16 21.5H17.6'
        stroke='#e5484d'
        strokeLinecap='round'
        strokeWidth='1.5'
      />
    </svg>
  );
}
