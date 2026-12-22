import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { GenerateMethodProps } from '@nostr-wot/ui';
import { nsecToBytes } from '@nostr-wot/data';
import { DiceIcon } from '@/assets/icons';
import { randomProfileName } from '@/utils/identity/display-name';
import type { GeneratedProfileDraft } from '@/types/session/login';
import { lang } from '../i18n/lang';

type Controls = Parameters<NonNullable<GenerateMethodProps['renderSetup']>>[0];
const es = lang === 'es';

function suggestAnother(current: string) {
  const next = randomProfileName();
  if (next !== current) return next;
  const first = randomProfileName(() => 0);
  return first !== current ? first : randomProfileName(() => 0.99);
}

export function StepHeader({ title, back }: { title: string; back: () => void }) {
  const t = useTranslations();
  return <div className="sky-step-head">
    <button className="nui-back" type="button" onClick={back}>{t('common.back')}</button>
    <h2 tabIndex={-1}>{title}</h2>
  </div>;
}

function Media({ kind, file, pick }: { kind: 'picture' | 'banner'; file?: File; pick: (file: File) => void }) {
  const t = useTranslations('shell.login.profile');
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const banner = kind === 'banner';
  const label = banner ? t(file ? 'changeBanner' : 'uploadBanner') : (es ? 'Foto de perfil' : 'Profile picture');
  return <label className={`obelisk-media-picker obelisk-${kind}-picker${file ? ' has-image' : ''}`}>
    {preview && <img alt="" src={preview} />}
    <span className="obelisk-media-prompt">{banner ? label : file ? t('change') : '+'}</span>
    <input type="file" accept="image/*" aria-label={label} onChange={e => {
      const selected = e.target.files?.[0];
      if (selected) pick(selected);
      e.target.value = '';
    }} />
  </label>;
}

export function AccountSetup({ controls: c, onDraft }: {
  controls: Controls; onDraft: (draft: GeneratedProfileDraft) => void;
}) {
  const t = useTranslations('shell.login');
  const [revealed, setRevealed] = useState(false);
  const [profile, setProfile] = useState(false);
  const [name, setName] = useState(() => randomProfileName());
  const [about, setAbout] = useState('');
  const [files, setFiles] = useState<Partial<Record<'banner' | 'picture', File>>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const mounted = useRef(false);
  const saving = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  if (!profile) return <section className="sky-setup">
    <StepHeader title={t('sdk.generated.title')} back={c.back} />
    <p>{es ? 'El archivo contiene tu clave privada sin cifrar. Quien tenga una copia puede usar tu cuenta. Guardalo en un lugar seguro.' :
      'The file contains your unencrypted private key. Anyone with a copy can use your account. Store it somewhere safe.'}</p>
    <button className="sky-reveal" type="button" aria-expanded={revealed} onClick={() => setRevealed(!revealed)}>
      {revealed ? (es ? 'Ocultar clave privada' : 'Hide private key') : (es ? 'Mostrar clave privada' : 'Show private key')}
    </button>
    {revealed && <code className="nui-key-display">{c.nsec}</code>}
    <button type="button" className="nui-login-button nui-key-download" data-done={c.downloaded} onClick={c.download}>
      {c.downloaded ? (es ? 'Volver a descargar' : 'Download again') : (es ? 'Descargar mi archivo de clave' : 'Download my key file')}
    </button>
    <label className="nui-warning"><input type="checkbox" disabled={!c.downloaded} checked={c.acknowledged}
      onChange={e => c.acknowledge(e.target.checked)} />{t('sdk.generated.acknowledge')}</label>
    <button type="button" className="nui-login-button" disabled={!c.downloaded || !c.acknowledged}
      onClick={() => { setRevealed(false); setProfile(true); }}>{t('sdk.generated.continue')}</button>
  </section>;

  async function publish() {
    if (saving.current || !c.downloaded || !c.acknowledged || !name.trim()) return;
    saving.current = true; setBusy(true); setError('');
    const draft: GeneratedProfileDraft = { name: name.trim(), about: about.trim(), picture: undefined, banner: undefined };
    try {
      for (const kind of ['picture', 'banner'] as const) {
        const file = files[kind];
        if (!file) continue;
        const { uploadToBlossom } = await import('@/services/media/blossom');
        if (!mounted.current) return;
        const key = nsecToBytes(c.nsec);
        if (!key) throw new Error('Invalid nsec');
        try { draft[kind] = await uploadToBlossom(file, key); }
        finally { key.fill(0); }
        if (!mounted.current) return;
      }
      onDraft(draft);
      await c.finish();
    } catch {
      if (mounted.current) setError(t('profile.uploadFailed'));
    } finally {
      saving.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <section className="sky-setup">
    <StepHeader title={t('sdk.profile.title')} back={() => { if (!saving.current) setProfile(false); }} />
    <p>{es ? 'Al guardar, tu perfil y las imágenes que elijas serán públicos en Nostr.' :
      'Saving makes this profile and the images you choose public on Nostr.'}</p>
    <fieldset className="sky-profile" disabled={busy}>
      <div className="obelisk-profile-media">
        {(['banner', 'picture'] as const).map(kind => <Media key={kind} kind={kind} file={files[kind]} pick={file => {
          if (!file.type.startsWith('image/')) { setError(t('profile.chooseImage')); return; }
          setError(''); setFiles(prev => ({ ...prev, [kind]: file }));
        }} />)}
      </div>
      <div className="nui-profile-fields">
        <label htmlFor="sky-new-name">{t('sdk.profile.displayName')}</label>
        <input className="nui-input obelisk-name-input" id="sky-new-name" maxLength={64} value={name} onChange={e => setName(e.target.value)} />
        <button type="button" className="obelisk-random-name" aria-label={t('profile.suggestName')}
          onClick={() => setName(suggestAnother(name))}><DiceIcon size={20} /></button>
      </div>
      <label>{t('profile.aboutOptional')}<input className="nui-input" maxLength={500} value={about}
        onChange={e => setAbout(e.target.value)} placeholder={t('sdk.profile.aboutPlaceholder')} /></label>
    </fieldset>
    {error && <span className="nui-error" role="alert">{error}</span>}
    <button className="nui-login-button" type="button" disabled={busy || !name.trim()} onClick={() => void publish()}>
      {busy ? t('sdk.profile.publishing') : t('sdk.profile.save')}
    </button>
  </section>;
}
