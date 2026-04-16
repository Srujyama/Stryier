import { useState, useEffect } from 'react';
import { ArrowUp } from 'lucide-react';
import { cn } from '../../lib/utils';

export default function ScrollToTopButton() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    function handleScroll() {
      setVisible(window.scrollY > 400);
    }
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  if (!visible) return null;

  return (
    <button
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      className={cn(
        'fixed bottom-6 right-6 z-40 w-10 h-10 rounded-full bg-card border border-border shadow-lg',
        'flex items-center justify-center text-muted-foreground hover:text-foreground',
        'transition-all duration-200 hover:shadow-xl hover:-translate-y-0.5',
        'animate-fade-in',
      )}
      aria-label="Scroll to top"
    >
      <ArrowUp size={16} />
    </button>
  );
}
