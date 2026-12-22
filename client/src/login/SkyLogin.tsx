import { useState } from 'react';
import { LoginModal, NostrSessionProvider } from '@nostr-wot/ui';
import { useTranslations } from 'next-intl';
import { useLoginFlow } from '@/hooks/session/useLoginFlow';
import { usePastedKeyStep } from '@/hooks/session/usePastedKeyStep';
import { GeneratedNpubStep } from '@/app/[locale]/app/login/GeneratedNpubStep';
import { PastedKeyNoticeStep } from '@/app/[locale]/app/login/PastedKeyNoticeStep';
import { OBELISK_NIP46_RELAYS } from '@/constants/nostr/nip46-relays';
import { SDK_LOGIN_COPY } from '@/constants/session/sdk-login-copy';
import { createMemorySignerStorage } from '@/services/session/signer-storage';
import { copyText } from '@/services/common/clipboard';
import { signerAppHref } from '@/utils/nip46/signer-link';
import { FileIcon, KeyIcon, LockIcon, ShieldIcon, SparklesIcon } from '@/assets/icons';
import { lang } from '../i18n/lang';
import { AccountSetup, StepHeader } from './AccountSetup';

type Props = { signal: AbortSignal; onClose: () => void; onSuccess: () => void };

export function SkyLogin({ signal, onClose, onSuccess }: Props) {
  const t = useTranslations();
  const [memory] = useState(createMemorySignerStorage);
  const flow = useLoginFlow({ onSuccess, onClose });
  const pasted = usePastedKeyStep(flow.onLogin);
  const spanish = lang === 'es';
  const title = t('shell.login.title');
  const signer = spanish ? 'App de firma' : 'Signer app';
  const methods = {
    generate: { label: t('shell.login.sdk.methods.generate'), hint: t('shell.login.sdk.methods.generateHint') },
    nip07: { label: t('shell.login.sdk.methods.extension'), hint: t('shell.login.sdk.methods.extensionHint') },
    nip46: { label: signer, hint: t('shell.login.sdk.methods.bunkerHint') },
    import: { label: t('shell.login.sdk.methods.importOrFile'), hint: t('shell.login.sdk.methods.importOrFileHint') },
  };
  function translate(source: string) {
    if (source === 'Remote signer connection method') return spanish ? 'Método de conexión del firmador' : source;
    const key = SDK_LOGIN_COPY[source];
    return typeof key === 'string' ? t(key) : source;
  }

  if (flow.generatedLogin) return <GeneratedNpubStep
    publishing={flow.profilePublishing} publishError={flow.profilePublishError}
    onRetryPublish={() => void flow.retryProfilePublish()} pubkey={flow.generatedLogin.pubkey}
    onClose={onClose} onBack={flow.backFromGenerated} shared={flow.shared} onShare={() => void flow.shareProfile()}
    finishing={flow.finishing} finishError={flow.finishError} onFinish={() => void flow.finish()} />;

  if (pasted.pending) return <PastedKeyNoticeStep onClose={onClose} onBack={pasted.back}
    onContinue={() => void pasted.confirm()} busy={pasted.busy} error={pasted.error} />;

  return <NostrSessionProvider autoRestore={false} signerStorage={memory} theme="la-crypta">
    <LoginModal open closeOnSuccess={false} onClose={onClose} layout="create-first"
      title={title} subtitle={t('shell.login.subtitle')} existingAccountLabel={t('shell.login.existingAccount')}
      modalClasses={{ modal: 'obelisk-login-modal' }}
      methods={['generate', 'nip07', 'nip46', 'import']} hideUnavailableNip07 noExtensionCta={false}
      requireKeyDownload keyFilePrefix="obelisk-sky" showRememberToggle={false}
      slots={{ header: <img src="/brand/sky-mark.svg" className="login-mark sky-login-mark" alt="Obelisk Sky" /> }}
      methodIcons={{ nip07: <LockIcon size={20} />, nip46: <ShieldIcon size={20} />,
        generate: <SparklesIcon size={20} />, import: <KeyIcon size={20} /> }}
      nip46Metadata={{ name: 'Obelisk Sky', url: location.origin, image: location.origin + '/brand/sky-mark.svg' }}
      nip46Relays={OBELISK_NIP46_RELAYS}
      nip46Connection={{ signerHref: signerAppHref, copyUri: copyText, labels: {
        openSigner: t('shell.login.signer.openApp'), pasteUri: t('shell.login.signer.useBunkerUri'),
        copyUri: t('shell.login.signer.copyUri'), copied: t('shell.login.signer.copied'),
        copyFailed: spanish ? 'No se pudo copiar' : 'Could not copy',
        regenerate: spanish ? 'Regenerar código de conexión' : 'Regenerate connection code',
        qrCopy: t('shell.login.signer.copyUri'), signerHint: t('shell.login.sdk.bunker.qrHint'),
      } }}
      guide={{ methods, translate, fileIcon: <FileIcon size={20} />, dialogLabel: title, closeLabel: t('common.close'),
        errorMessage: message => typeof SDK_LOGIN_COPY[message] === 'string' ? translate(message) : t('shell.login.keyLoginFailed'),
        stepHeader: (method, back) => <StepHeader title={methods[method].label} back={back} />,
        setup: controls => <AccountSetup controls={controls} onDraft={flow.updateGeneratedProfile} />,
      }}
      onLogin={async account => {
        if (signal.aborted) { await account.signer.close?.(); return; }
        await pasted.intercept(account);
      }} />
  </NostrSessionProvider>;
}
