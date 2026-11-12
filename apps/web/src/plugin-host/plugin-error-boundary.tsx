import { isNotFound } from '@tanstack/react-router';
import { Component, type ReactNode } from 'react';

interface Props {
  pluginId: string;
  resetKey?: string;
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class PluginErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  // a new resetKey clears a caught error without remounting children that never threw
  componentDidUpdate(prevProps: Props): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  componentDidCatch(error: Error): void {
    if (isNotFound(error)) return;
    console.error(`[plugin-host] plugin "${this.props.pluginId}" threw:`, error);
  }

  render(): ReactNode {
    if (this.state.error) {
      // A plugin's notFound() is routing, not a crash: rethrown so the route's notFoundComponent renders it.
      if (isNotFound(this.state.error)) {
        throw this.state.error;
      }
      return (
        <div
          style={{
            padding: '0.75rem',
            border: '1px dashed crimson',
            borderRadius: '0.5rem',
            fontSize: '0.875rem',
            color: 'crimson',
          }}
        >
          Plugin <code>{this.props.pluginId}</code> failed to render: {this.state.error.message}
        </div>
      );
    }
    return this.props.children;
  }
}
