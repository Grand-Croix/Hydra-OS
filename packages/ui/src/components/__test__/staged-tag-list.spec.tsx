import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { StagedTagList } from '../staged-tag-list';

Element.prototype.scrollIntoView = vi.fn();

const red = { id: 'red', name: 'Cabling Red', color: 'f44336' };
const green = { id: 'green', name: 'Cabling Green', color: '4caf50' };
const oob = { id: 'oob', name: 'OOB', color: null };

function renderList(props: Partial<Parameters<typeof StagedTagList>[0]> = {}) {
  const onSave = vi.fn(async () => undefined);
  render(<StagedTagList assigned={[red, green]} available={[oob]} onSave={onSave} {...props} />);
  return { onSave };
}

const saveButton = () => screen.queryByRole('button', { name: 'Save' });

describe('StagedTagList', () => {
  it('starts clean and mirrors the assigned tags', () => {
    renderList();

    expect(screen.getByRole('button', { name: 'Remove tag Cabling Red' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove tag Cabling Green' })).toBeInTheDocument();
    expect(saveButton()).toBeNull();
  });

  it('stages a removal on click, shows Save and Cancel, and undoes on a second click', () => {
    renderList();

    fireEvent.click(screen.getByRole('button', { name: 'Remove tag Cabling Red' }));
    expect(screen.getByRole('button', { name: 'Undo removing tag Cabling Red' })).toBeInTheDocument();
    expect(saveButton()).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Undo removing tag Cabling Red' }));
    expect(screen.getByRole('button', { name: 'Remove tag Cabling Red' })).toBeInTheDocument();
    expect(saveButton()).toBeNull();
  });

  it('follows a refetched assignment after a stage and undo', () => {
    const onSave = vi.fn(async () => undefined);
    const { rerender } = render(<StagedTagList assigned={[red]} available={[green, oob]} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag Cabling Red' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo removing tag Cabling Red' }));

    rerender(<StagedTagList assigned={[red, green]} available={[oob]} onSave={onSave} />);

    expect(screen.getByRole('button', { name: 'Remove tag Cabling Green' })).toBeInTheDocument();
    expect(saveButton()).toBeNull();
  });

  it('renders a pre-staged addition as an added chip and marks the list dirty', () => {
    renderList({ defaultSelectedIds: ['red', 'green', 'oob'] });

    expect(screen.getByRole('button', { name: 'Remove tag OOB' })).toBeInTheDocument();
    expect(saveButton()).toBeInTheDocument();
  });

  it('stages an addition picked from the combobox', async () => {
    renderList();

    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'OOB' }));

    expect(screen.getByRole('button', { name: 'Remove tag OOB' })).toBeInTheDocument();
    expect(saveButton()).toBeInTheDocument();
  });

  it('saves the staged set and returns to the clean state once the save resolves', async () => {
    const { onSave } = renderList({ defaultSelectedIds: ['red', 'oob'] });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });

    expect(onSave).toHaveBeenCalledWith(['red', 'oob']);
    expect(saveButton()).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove tag Cabling Green' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove tag OOB' })).toBeNull();
  });

  it('keeps the staged edits when the save rejects so the user can retry', async () => {
    const onSave = vi.fn(async () => {
      throw new Error('boom');
    });
    render(<StagedTagList assigned={[red, green]} available={[oob]} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag Cabling Red' }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });

    expect(onSave).toHaveBeenCalledWith(['green']);
    expect(screen.getByRole('button', { name: 'Undo removing tag Cabling Red' })).toBeInTheDocument();
    expect(saveButton()).toBeInTheDocument();
  });

  it('cancel discards the staged edits without saving', () => {
    const { onSave } = renderList({ defaultSelectedIds: ['red'] });

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Remove tag Cabling Green' })).toBeInTheDocument();
    expect(saveButton()).toBeNull();
  });
});
