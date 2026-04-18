import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import HelpTip from './HelpTip';

describe('HelpTip', () => {
  it('renders the trigger button with accessible label', () => {
    render(<HelpTip content="This explains the thing" />);
    const btn = screen.getByRole('button', { name: /more info/i });
    expect(btn).toBeInTheDocument();
  });

  it('renders an icon inside the trigger', () => {
    const { container } = render(<HelpTip content="x" />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
  });
});
