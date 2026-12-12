'use client';

import { Component, type ReactNode } from 'react';
import { useBookingStore } from '@/store/useBookingStore';

type Props = {
  children: ReactNode;
};

type State = {
  hasError: boolean;
};

export class SceneErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(): void {
    const store = useBookingStore.getState();
    store.setWebglOk(false);
    store.setQualityFallbackNotice(
      '3D view unavailable on this device — using 2D seat chart',
    );
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}
