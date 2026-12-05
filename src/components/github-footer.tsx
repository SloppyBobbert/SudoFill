import { ExternalLink } from 'lucide-react';

const GITHUB_REPO_URL = 'https://github.com/SloppyBobbert/SudoFill';

export function GithubFooter({ className = '' }: { className?: string }) {
  return (
    <footer className={`flex items-center justify-center ${className}`}>
      <a
        className='inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-muted transition-colors hover:text-ink-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
        href={GITHUB_REPO_URL}
        rel='noreferrer noopener'
        target='_blank'
      >
        GitHub
        <ExternalLink className='h-3 w-3' />
      </a>
    </footer>
  );
}
