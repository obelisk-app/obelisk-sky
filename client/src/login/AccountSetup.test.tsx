// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { AccountSetup } from './AccountSetup';

const upload = vi.hoisted(() => vi.fn(async () => 'https://test.example/picture.png'));
vi.mock('@/services/media/blossom', () => ({ uploadToBlossom: upload }));
vi.mock('@nostr-wot/data', () => ({ nsecToBytes: () => new Uint8Array(32) }));
vi.mock('../i18n/lang', () => ({ lang: 'es' }));

function setup() {
  const controls: ComponentProps<typeof AccountSetup>['controls'] = {
    nsec: 'hidden-test-key', downloaded: false, acknowledged: false,
    download: vi.fn(), acknowledge: vi.fn(), back: vi.fn(), finish: vi.fn(),
  };
  const draft = vi.fn();
  const ui = () => <AccountSetup controls={{ ...controls }} onDraft={draft} />;
  const { rerender, unmount } = render(ui());
  const proceed = () => screen.getByText('Continuar') as HTMLButtonElement;
  const confirm = () => {
    controls.downloaded = true; rerender(ui()); expect(proceed().disabled).toBe(true);
    controls.acknowledged = true; rerender(ui()); fireEvent.click(proceed());
  };
  return { draft, controls, confirm, proceed, unmount };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); upload.mockClear(); });

describe('Sky account setup in Spanish', () => {
  it('keeps the key hidden, requires the backup and retains the draft on back', async () => {
    const { draft, controls, proceed, confirm } = setup();
    expect(screen.queryByText(controls.nsec)).toBeNull();
    expect(proceed().disabled).toBe(true);
    fireEvent.click(screen.getByText('Mostrar clave privada'));
    expect(screen.getByText(controls.nsec)).toBeTruthy();
    confirm();
    const name = screen.getByLabelText('Nombre') as HTMLInputElement;
    const suggested = name.value; expect(suggested).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Sugerir otro nombre')); expect(name.value).not.toBe(suggested);
    fireEvent.change(name, { target: { value: ' Sofi ' } });
    fireEvent.change(screen.getByLabelText('Sobre mí (opcional)'), { target: { value: ' Rosario ' } });
    fireEvent.click(screen.getByText('Volver'));
    expect(screen.queryByText(controls.nsec)).toBeNull();
    fireEvent.click(proceed()); expect(controls.finish).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Guardar el perfil y continuar'));
    expect(draft).toHaveBeenCalledWith(expect.objectContaining({ name: 'Sofi', about: 'Rosario' }));
    await waitFor(() => expect(controls.finish).toHaveBeenCalledOnce());
    expect(upload).not.toHaveBeenCalled();
  });

  it('waits for Save to upload, offers a retry and releases the local preview', async () => {
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:preview', revokeObjectURL });
    try {
      const { draft, confirm, controls, unmount } = setup(); confirm();
      upload.mockRejectedValueOnce(new Error('offline'));
      fireEvent.change(screen.getByLabelText('Foto de perfil'), { target: { files: [new File(['test'], 'p.png', { type: 'image/png' })] } });
      expect(upload).not.toHaveBeenCalled();
      const save = screen.getByText('Guardar el perfil y continuar');
      fireEvent.click(save);
      await screen.findByRole('alert'); expect(controls.finish).not.toHaveBeenCalled();
      fireEvent.click(save);
      await waitFor(() => expect(controls.finish).toHaveBeenCalledOnce());
      expect(draft).toHaveBeenCalledWith(expect.objectContaining({ picture: 'https://test.example/picture.png' }));
      unmount(); expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview');
    } finally { vi.unstubAllGlobals(); }
  });
});
