// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PickerModal } from './picker-modal';

describe('PickerModal', () => {
  afterEach(cleanup);

  it('names the header close button Close', () => {
    const onClose = vi.fn();
    render(
      <PickerModal title="Rescue boot" onClose={onClose} width="w-[560px]" confirmLabel="Run" onConfirm={() => {}}>
        <p>body</p>
      </PickerModal>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
