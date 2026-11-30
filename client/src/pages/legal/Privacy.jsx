import React from 'react';
import { Link } from 'react-router-dom';
import {
    Shield, Database, UserCheck, Lock, Mail, Eye, CalendarDays, CloudUpload, Server,
    Clock, Baby, Share2, Globe,
} from 'lucide-react';
import PublicPageShell from '../../components/layout/PublicPageShell';
import { PageHero, DocLayout } from '../../components/public/PublicKit';
import LEGAL from '../../shared/legal';

// Privacy Policy. Every claim here should match what the code does: check the service list
// against server/.env.example and the encryption wording against Security.jsx and
// docs/PRIVATE_CHATS.md. The operator, address and dates come from shared/legal.js.

const List = ({ items }) => <ul>{items.map(t => <li key={t}>{t}</li>)}</ul>;

const SECTIONS = [
    {
        id: 'overview',
        icon: Eye,
        title: 'Overview',
        content: (
            <>
                <p>This policy explains what personal data Oruinwan collects, why, who it is shared with, and the choices you have. It covers the website at{' '}
                    <a href={LEGAL.website}>{LEGAL.domain}</a>, the desktop apps and the Android and iPhone apps.</p>
                <p>Oruinwan is run by <strong>{LEGAL.operatorLine}</strong>, run by a solo developer from a remote location in India (“we”, “us”). For your account data we are the data fiduciary under India’s
                    Digital Personal Data Protection Act, 2023. For the content inside a workspace, the workspace owner decides who can see it, and we process it on their behalf.</p>
                <List items={[
                    'We do not sell personal data or use it for advertising.',
                    'We do not use your messages or files to train AI models.',
                    'Workspace admins cannot read your messages, and there are no per-person activity reports.',
                    'You can download your data or delete your account at any time.',
                ]} />
            </>
        ),
    },
    {
        id: 'collection',
        icon: Database,
        title: 'What we collect',
        content: (
            <>
                <h3>What you give us</h3>
                <List items={[
                    'Account: name, username, email address, date of birth (to check the minimum age; only you can see it), and a password stored as a one-way hash. If you sign in with Google: your Google name, email and profile picture.',
                    'Profile details you choose to add: photo, job title, status, time zone.',
                    'Workspace content: messages, files, notes, tasks, polls, whiteboards, meeting notes, transcripts and recordings, and Oruinwan AI conversations and memory.',
                    'Payments (Pro only): the workspace, plan, member count and Razorpay payment and subscription ids. Razorpay collects your card, UPI or bank details; we never see or store them.',
                    'Messages you send us: support requests and emails.',
                ]} />
                <h3>What is collected as you use Oruinwan</h3>
                <List items={[
                    'Sign-in and security records: devices and sessions (device name, platform, app version), IP address, sign-in times, two-factor and passkey settings.',
                    'Push notification tokens for your devices.',
                    'Call data: who joined a huddle and when. Audio and video travel directly between devices or through a relay server, and are not stored unless someone records the call.',
                    'Error and performance logs on our server, kept for a short time to fix problems.',
                    'Phone apps only: anonymous usage events (app opened, screen viewed, signed in) through Google Firebase Analytics. Never message content. You can turn this off in the app under Settings → Privacy.',
                ]} />
                <p>The website uses no analytics or advertising trackers. See <Link to="/cookies">Cookie settings</Link>.</p>
            </>
        ),
    },
    {
        id: 'usage',
        icon: Shield,
        title: 'Why we use it',
        content: (
            <>
                <List items={[
                    'To create your account, sign you in and keep it secure (including spotting misuse).',
                    'To run the service: deliver messages, files, calls and notifications to the people you share them with.',
                    'To answer Oruinwan AI requests you make.',
                    'To bill Pro subscriptions and keep payment records the law requires.',
                    'To send service emails: verification, invitations, password resets, receipts and important changes. We send no marketing email unless you opt in.',
                    'To answer support requests, and to meet legal obligations and enforce our Terms.',
                ]} />
                <p>We process your data because you asked us to provide Oruinwan (your consent when you sign up and use a feature), and where the law requires or allows it.
                    You can withdraw consent at any time by turning a feature off or deleting your account; this does not affect processing already done.</p>
            </>
        ),
    },
    {
        id: 'encryption',
        icon: Lock,
        title: 'How your messages are protected',
        content: (
            <>
                <List items={[
                    'Messages in channels and direct messages are encrypted on your device (AES-256-GCM, one key per conversation) before they reach our server.',
                    'The server keeps a sealed copy of each conversation key so AI agents can answer in a conversation, new devices can see history, and you can recover access after a password reset. Whoever runs the server holds the key that opens these copies; we use them only for those purposes, never to show messages to admins.',
                    'Private chats (where switched on) are end-to-end encrypted: only the two people’s devices hold the keys, and the server cannot read them.',
                    'All traffic between the apps and the server uses HTTPS.',
                ]} />
                <p>More detail is on the <Link to="/security">Security</Link> page.</p>
            </>
        ),
    },
    {
        id: 'providers',
        icon: Share2,
        title: 'Who we share it with',
        content: (
            <>
                <p>We share personal data only with these service providers, only for the purpose listed, or when you choose to connect a service:</p>
                <ul>
                    <li><strong>Amazon Web Services</strong> (hosting, Mumbai region, India): our servers, databases, file storage and backups.</li>
                    <li><strong>Brevo</strong> (email): sends verification, invitation, password reset and other account emails.</li>
                    <li><strong>Google Firebase</strong> (phone apps): delivers push notifications, and the anonymous analytics described above.</li>
                    <li><strong>Razorpay</strong> (payments, Pro only): processes payments and subscriptions.</li>
                    <li><strong>Anthropic</strong> (Oruinwan AI): receives the question you ask and the content you choose to include, to produce an answer. It is not used to train models.</li>
                    <li><strong>GIPHY</strong> (GIFs and stickers): receives your GIF search words through our server, without your name or account details.</li>
                    <li><strong>Google</strong> (optional): Sign in with Google and Google Drive backup, described below.</li>
                    <li><strong>Services you connect</strong>: AI agents you add with your own key (such as OpenAI, Google Gemini or xAI), and integrations such as GitHub, GitLab, Jira or Confluence receive what you send them under their own privacy policies.</li>
                </ul>
                <p>We may also disclose data when Indian law, a court order or a lawful request from a government authority requires it, or to protect someone’s safety.
                    If Oruinwan is ever transferred to another business, your data would move with it under this policy, and we would tell you first.</p>
            </>
        ),
    },
    {
        id: 'google',
        icon: CloudUpload,
        title: 'Google user data',
        content: (
            <>
                <ul>
                    <li><strong>Sign in with Google</strong>: your name, email address and profile picture, used only to create and sign in to your Oruinwan account.</li>
                    <li><strong>Google Drive backup</strong> (optional, Settings → Backup): the <code>drive.appdata</code> permission, which lets Oruinwan create, read and update one backup file in a hidden app folder in your Drive. Oruinwan cannot see, open or change any of your other Drive files.</li>
                </ul>
                <p>The backup file is encrypted before it leaves our server and is overwritten by each new backup. We keep the Google access token encrypted on our server only so automatic backups can run.
                    You can disconnect at any time in Settings → Backup, optionally deleting the backup from your Drive, or revoke access from your Google Account.</p>
                <p>We do not sell Google user data, use it for advertising, share it with third parties, or use it to train AI models. Oruinwan’s use and transfer of information received from Google APIs adheres to the{' '}
                    <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>
            </>
        ),
    },
    {
        id: 'location',
        icon: Globe,
        title: 'Where your data is',
        content: (
            <p>Our servers and backups are in India (AWS, Mumbai). Some providers above, such as Brevo, Google, Anthropic and GIPHY, process data in other countries.
                We transfer data abroad only to the extent the provider needs it, and only to countries the Government of India has not restricted.</p>
        ),
    },
    {
        id: 'retention',
        icon: Clock,
        title: 'How long we keep it',
        content: (
            <List items={[
                'Account data: for as long as your account exists. Deleting your account erases your profile, sign-in details, devices, keys and AI memory straight away.',
                'Messages and files: until they are deleted by you, by a workspace retention setting, or with the workspace. Messages you sent in shared conversations stay for the other members, shown as “[Deleted User]”.',
                'Backups: server backups are overwritten on a rolling basis and are gone within 30 days.',
                'Payment records: as long as Indian tax and accounting law requires (normally 8 years).',
                'Security logs: as long as needed to keep the service secure, and at least as long as the law requires.',
            ]} />
        ),
    },
    {
        id: 'rights',
        icon: UserCheck,
        title: 'Your rights',
        content: (
            <>
                <p>Wherever you live, you can:</p>
                <ul>
                    <li><strong>See and download</strong> your data: Settings → Your data → Download.</li>
                    <li><strong>Correct</strong> it: edit your profile, or ask us.</li>
                    <li><strong>Delete</strong> it: delete messages, or your whole account (<Link to="/delete-account">how</Link>).</li>
                    <li><strong>Withdraw consent</strong>: turn off optional features (AI, Drive backup, phone analytics) or delete your account.</li>
                    <li><strong>Nominate</strong> someone to exercise these rights if you die or can no longer do so, by writing to us.</li>
                    <li><strong>Complain</strong>: to our Grievance Officer below, and, if you are not satisfied, to the Data Protection Board of India.</li>
                </ul>
                <p>Write to <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a> from the address on your account. We may need to confirm it’s you before acting.</p>
            </>
        ),
    },
    {
        id: 'children',
        icon: Baby,
        title: 'Children',
        content: (
            <p>You must be at least {LEGAL.minAge} to create an account. People under 18 may use Oruinwan only with a parent’s or guardian’s consent.
                We do not track children, show them advertising, or profile their behaviour. If you believe a child is using Oruinwan without consent, write to us and we will delete the account.</p>
        ),
    },
    {
        id: 'security',
        icon: Server,
        title: 'Security',
        content: (
            <p>Besides message encryption, we use HTTPS everywhere, hashed passwords, optional two-factor sign-in and passkeys, access checks on every request, and audit logs of admin actions.
                No system is perfectly secure; if a breach affects your personal data, we will tell you and the Data Protection Board of India as the law requires.</p>
        ),
    },
    {
        id: 'contact',
        icon: Mail,
        title: 'Contact and Grievance Officer',
        content: (
            <>
                <p>For privacy questions, requests or complaints:</p>
                <div className="orw-contact-card">
                    <strong>Grievance Officer:</strong> {LEGAL.grievanceOfficer}<br />
                    <strong>Business:</strong> {LEGAL.operatorLine}<br />
                    <strong>Location:</strong> {LEGAL.addressLine}<br />
                    <strong>Email:</strong> {LEGAL.emails.map((e, i) => <React.Fragment key={e}>{i > 0 && ', '}<a href={`mailto:${e}`}>{e}</a></React.Fragment>)}<br />
                    <strong>Response:</strong> we acknowledge within 24 hours and resolve within 15 days
                </div>
                <p>We may update this policy. For changes that matter, we tell you by email or in the app before they take effect.</p>
            </>
        ),
    },
];

export default function Privacy() {
    return (
        <PublicPageShell title="Privacy Policy">
            <PageHero
                crumb="Privacy Policy"
                eyebrow="Privacy Policy"
                icon={Shield}
                title={<>Your privacy <span className="orw-gloss-text">matters.</span></>}
                lead="What Oruinwan collects, why, who sees it, and how you stay in control. No advertising, no selling data, no training AI on your messages."
                meta={<span><CalendarDays size={14} aria-hidden="true" /> Last updated: {LEGAL.updated}</span>}
            />
            <DocLayout numbered sections={SECTIONS} tocLabel="Contents" />
        </PublicPageShell>
    );
}
