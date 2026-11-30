import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Cookie } from 'lucide-react';
import PublicPageShell from '../../components/layout/PublicPageShell';
import { PageHero, Block, Callout } from '../../components/public/PublicKit';
import BRAND from '../../shared/brand';

// What the website stores in the browser, and a way to clear the optional part.
// The website runs no analytics or advertising trackers; keep this list in step with
// server/utils/cookieHelper.js, devices.service.js (oruinwan_did), sso.routes.js and the
// localStorage keys the client writes. Phone analytics are switched in the app, not here.

const ESSENTIAL = [
    { name: 'jwt', what: 'Keeps you signed in. httpOnly, so page scripts can’t read it. Removed when you sign out.' },
    { name: 'oruinwan_did', what: 'Identifies this browser as one of your devices, for Settings → Devices and call hand-over.' },
    { name: 'sso_state_*, sso_app_*, sso_device_*', what: 'Short-lived, only during Google or single sign-on. Protect the sign-in from forgery.' },
    { name: 'oru_web', what: 'Remembers that you chose the full website instead of the phone layout.' },
];

const PREFERENCES = [
    'Theme, design (Glass or Unslop) and colour choices',
    'The last workspace you opened, sidebar and panel layout',
    'Drafts you haven’t sent yet, recent searches and dismissed tips',
    'Encryption keys for your conversations on this device (IndexedDB)',
];

// Local storage that isn't needed to stay signed in or decrypt messages.
const CLEARABLE = /^(oruinwan\.look|lastWorkspaceId|currentWorkspace|oruinwan_cookie_prefs|chttrix_cookie_prefs|oru\.tasks\.wide)$|recent_searches|draft|tour|dismiss|sidebar/i;

function clearPreferences() {
    let n = 0;
    try {
        for (const key of Object.keys(localStorage)) {
            if (CLEARABLE.test(key)) { localStorage.removeItem(key); n += 1; }
        }
    } catch { /* storage blocked: nothing to clear */ }
    return n;
}

export default function CookieSettings() {
    const [cleared, setCleared] = useState(null);

    return (
        <PublicPageShell title="Cookie Settings">
            <PageHero
                crumb="Cookie settings"
                eyebrow="Cookies"
                icon={Cookie}
                title={<>Only what’s <span className="orw-gloss-text">needed.</span></>}
                lead={`${BRAND.name}’s website uses no analytics, advertising or tracking cookies. It stores only what it needs to keep you signed in and remember your settings.`}
            />

            <Block eyebrow="Essential" title="Cookies that keep you signed in.">
                <ul className="orw-rows" data-reveal style={{ maxWidth: 860 }}>
                    {ESSENTIAL.map((c) => (
                        <li key={c.name} className="orw-row">
                            <div>
                                <h3><span className="orw-code">{c.name}</span></h3>
                                <p>{c.what}</p>
                            </div>
                            <span className="orw-tag orw-tag--good">Always on</span>
                        </li>
                    ))}
                </ul>
                <p className="orw-hint" style={{ marginTop: 16, maxWidth: 640 }}>
                    These are set by {BRAND.name} itself, never by another company, and can’t be turned off without signing out. Your browser’s settings can block them, but then sign-in won’t work.
                </p>
            </Block>

            <Block eyebrow="On this device" title="Settings stored in your browser." slab>
                <div className="orw-prose" data-reveal style={{ maxWidth: 720 }}>
                    <p>{BRAND.name} also keeps some things in your browser’s local storage, so the app opens the way you left it. They never leave this device.</p>
                    <ul>{PREFERENCES.map((p) => <li key={p}>{p}</li>)}</ul>
                </div>
                <div data-reveal style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginTop: 24 }}>
                    <button type="button" className="orw-btn orw-btn--ghost" onClick={() => setCleared(clearPreferences())}>
                        Clear saved preferences
                    </button>
                    <span role="status" aria-live="polite" className="orw-status orw-status--ok" style={{ visibility: cleared === null ? 'hidden' : 'visible' }}>
                        {cleared === null ? '' : cleared ? 'Preferences cleared on this device' : 'Nothing to clear'}
                    </span>
                </div>
                <p className="orw-hint" style={{ marginTop: 16, maxWidth: 640 }}>
                    This keeps you signed in and keeps your encryption keys. To remove everything, sign out and clear this site’s data in your browser.
                </p>
            </Block>

            <Block eyebrow="Phone apps" title="Analytics in the Android and iPhone apps.">
                <div data-reveal style={{ maxWidth: 760 }}>
                    <Callout>
                        The phone apps send anonymous usage events (app opened, screen viewed) to Google Firebase Analytics, never message content.
                        Turn this off in the app under <strong>Settings → Privacy</strong>.
                    </Callout>
                </div>
                <p className="orw-hint" style={{ marginTop: 16, maxWidth: 640 }}>
                    More in our <Link className="orw-link" to="/privacy">Privacy Policy</Link>.
                </p>
            </Block>
        </PublicPageShell>
    );
}
