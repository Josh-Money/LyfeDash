import { Component, type ReactNode } from 'react';

/** A card that throws shows this instead of taking the page down. */
export class Boundary extends Component<{ children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  componentDidCatch(e: Error) { console.error('card', e); }
  render() {
    return this.state.err
      ? <section className="card"><p className="card-error err">This card could not draw: {this.state.err.message}</p></section>
      : this.props.children;
  }
}
