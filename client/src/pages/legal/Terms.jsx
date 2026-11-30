import React from 'react';
import { Link } from 'react-router-dom';
import {
    Scale, UserCheck, AlertOctagon, FileText, CreditCard, Sparkles, Puzzle, Power,
    AlertTriangle, ScrollText, Gavel, Mail, CalendarDays, Building2,
} from 'lucide-react';
import PublicPageShell from '../../components/layout/PublicPageShell';
import { PageHero, DocLayout } from '../../components/public/PublicKit';
import LEGAL from '../../shared/legal';

// Terms of Service. The operator, address, law and dates come from shared/legal.js.
// Keep the plans and billing wording in step with Refunds.jsx and docs/BUSINESS_MODEL.md.

const List = ({ items }) => <ul>{items.map(t => <li key={typeof t === 'string' ? t : t.key}>{t}</li>)}</ul>;

const SECTIONS = [
    {
        id: 'who',
        icon: Building2,
        title: 'Who we are',
        content: (
            <>
                <p>Oruinwan is offered by <strong>{LEGAL.operatorLine}</strong> (“Poelys”, “we”, “us”), run by a solo developer from a remote location in India.
                    Oruinwan is available at <a href={LEGAL.website}>{LEGAL.domain}</a>, as desktop apps, and as Android and iPhone apps.</p>
                <p>These Terms of Service (“Terms”) are an agreement between you and Poelys. By creating an account or using Oruinwan you accept these Terms
                    and our <Link to="/privacy">Privacy Policy</Link>. If you don’t agree, please don’t use Oruinwan.</p>
                <p>These Terms are an electronic record under the Information Technology Act, 2000 and the rules made under it, and need no physical or digital signature.</p>
            </>
        ),
    },
    {
        id: 'accounts',
        icon: UserCheck,
        title: 'Your account',
        content: (
            <>
                <p>You must be at least {LEGAL.minAge} years old to create an account. If you are under 18, or under the age of majority where you live,
                    you may use Oruinwan only with the consent of a parent or legal guardian, who accepts these Terms for you.</p>
                <p>If you use Oruinwan for an organisation, you confirm that you may accept these Terms for it, and “you” includes that organisation.</p>
                <List items={[
                    'Give accurate details when you sign up and keep them current.',
                    'One account per person. Don’t share your password or sign-in codes.',
                    'Keep your password, passkeys and two-factor codes safe. You are responsible for what happens under your account.',
                    'Tell us straight away at admin@poelys.com if you think someone else has used your account.',
                ]} />
            </>
        ),
    },
    {
        id: 'workspaces',
        icon: Scale,
        title: 'Workspaces and roles',
        content: (
            <>
                <p>Content lives in workspaces. The person who creates a workspace is its owner and controls it: who can join, members’ roles, settings such as message retention,
                    and whether the workspace is deleted. Owners and admins may set rules for their workspace, as long as those rules don’t conflict with these Terms.</p>
                <p>If you join a workspace run by an organisation, that organisation may manage or remove your membership, and its own policies may apply to you as well.</p>
            </>
        ),
    },
    {
        id: 'usage',
        icon: AlertOctagon,
        title: 'Acceptable use',
        content: (
            <>
                <p>Use Oruinwan lawfully and respectfully. You must not use it to:</p>
                <List items={[
                    'break any law, including the Information Technology Act, 2000 and the rules made under it;',
                    'share content that is obscene, sexually exploits children, is defamatory, invades someone’s privacy, promotes hatred or violence, or infringes someone’s intellectual property;',
                    'harass, threaten, impersonate or deceive anyone;',
                    'send spam, malware, phishing or anything meant to harm devices or data;',
                    'get into accounts, workspaces or systems you have no right to, or get around limits, plans or security measures;',
                    'scrape, overload or disrupt the service, or copy or resell it;',
                    'build a competing product from our code, design or content in breach of their licences.',
                ]} />
                <p>We may remove content or suspend accounts that break these rules, or when a court or government authority lawfully requires it.
                    Where we can, we tell you why and give you a chance to respond.</p>
            </>
        ),
    },
    {
        id: 'content',
        icon: FileText,
        title: 'Your content',
        content: (
            <>
                <p>You own what you create in Oruinwan: messages, files, notes, tasks, whiteboards and recordings. We claim no ownership of it.</p>
                <p>You give Poelys a limited licence to store, copy, process, encrypt, transmit and display your content only as needed to run Oruinwan for you and the people
                    you share it with, including making backups and sending it to services you turn on (such as an AI provider or an integration). The licence ends when the content is deleted,
                    apart from backup copies, which are overwritten on their normal schedule.</p>
                <p>We don’t sell your content, use it for advertising, or use it to train AI models.</p>
                <p>You are responsible for your content and for having the right to share it. If you see content that breaks these Terms, report it to the{' '}
                    <a href="#grievance">Grievance Officer</a>.</p>
            </>
        ),
    },
    {
        id: 'ours',
        icon: ScrollText,
        title: 'Our software and brand',
        content: (
            <>
                <p>Oruinwan’s source code is published under the MIT License on GitHub, and you may use that code as the licence allows.
                    The Oruinwan name, logo and the service at {LEGAL.domain} are not part of that licence: you may not use them in a way that suggests you are Oruinwan or that we endorse you.</p>
                <p>If you send us feedback or ideas, we may use them without owing you anything.</p>
            </>
        ),
    },
    {
        id: 'plans',
        icon: CreditCard,
        title: 'Plans, prices and payment',
        content: (
            <>
                <p>Oruinwan Free costs nothing and has the limits shown on <Link to="/pricing">Pricing</Link>. Oruinwan Pro is a paid subscription for a whole workspace:</p>
                <List items={[
                    'Pro is priced per member: US$6 a month, or US$5 a month billed yearly (₹499 or ₹399 in India). Prices shown at checkout are final; applicable taxes are added where required.',
                    'The workspace owner buys Pro. Every member of that workspace gets Pro for as long as the subscription is active.',
                    'Payments are processed by Razorpay. We never see or store your full card or bank details.',
                    'Subscriptions renew automatically at the end of each period until cancelled. The member count at renewal decides the next charge.',
                    'If we change prices, we tell workspace owners at least 30 days before the change applies to their next renewal.',
                ]} />
                <p>Pro is a digital service, switched on as soon as payment succeeds; nothing is shipped. Cancelling and refunds are covered by our{' '}
                    <Link to="/refunds">Cancellation &amp; Refund Policy</Link>, which is part of these Terms. In the Google Play version of the app, Pro can’t be bought; it is bought on the website.</p>
            </>
        ),
    },
    {
        id: 'ai',
        icon: Sparkles,
        title: 'Oruinwan AI and agents',
        content: (
            <>
                <p>Oruinwan AI and the AI agents you can add (such as Claude, ChatGPT, Gemini or Grok) send your question, and the content you choose to include, to the AI provider to produce an answer.
                    Answers are generated automatically and can be wrong, incomplete or out of date. Check anything important before you rely on it.</p>
                <p>When you connect an agent with your own API key, your use of it is also governed by that provider’s terms, and that provider bills you directly.
                    Workspace admins can turn AI off for their workspace.</p>
            </>
        ),
    },
    {
        id: 'third-party',
        icon: Puzzle,
        title: 'Other services',
        content: (
            <p>Oruinwan connects to services run by others, such as Google sign-in and Google Drive backup, GIPHY, GitHub, Jira and other integrations you choose to connect.
                Those services have their own terms and privacy policies, and we are not responsible for them. You can disconnect them at any time.</p>
        ),
    },
    {
        id: 'ending',
        icon: Power,
        title: 'Ending your use',
        content: (
            <>
                <p>You can stop using Oruinwan at any time and delete your account from Settings (see <Link to="/delete-account">Delete your account</Link>).
                    A workspace owner can delete their workspace.</p>
                <p>We may suspend or close an account or workspace that seriously or repeatedly breaks these Terms, puts other people or the service at risk, or when the law requires it.
                    Unless the law or a safety reason prevents it, we tell you first and give you a chance to download your data.</p>
                <p>We may change or stop features. If we ever stop offering Oruinwan altogether, we will give at least 30 days’ notice so you can export your data, and refund any unused prepaid period of Pro.</p>
            </>
        ),
    },
    {
        id: 'liability',
        icon: AlertTriangle,
        title: 'Disclaimers and liability',
        content: (
            <>
                <p>We work hard to keep Oruinwan secure and available, but it is provided “as is” and “as available”. To the extent the law allows, we make no promise that it will be uninterrupted,
                    error-free or suited to a particular purpose. Keep your own copies of anything you can’t afford to lose; Settings lets you download your data.</p>
                <p>To the extent the law allows, Poelys is not liable for indirect or consequential losses, such as lost profits, lost data or lost business, and our total liability for any claim
                    about Oruinwan is limited to the greater of the amount you paid us for Oruinwan in the 12 months before the claim, or ₹5,000.</p>
                <p>Nothing in these Terms limits liability that cannot be limited by law, or your rights as a consumer under the Consumer Protection Act, 2019.</p>
                <p>You agree to compensate Poelys for losses caused by your content or by your breaking these Terms or the law.</p>
            </>
        ),
    },
    {
        id: 'changes',
        icon: CalendarDays,
        title: 'Changes to these Terms',
        content: (
            <p>We may update these Terms. For changes that matter, we tell you by email or in the app at least 14 days before they take effect. The date at the top shows the latest version.
                If you keep using Oruinwan after a change takes effect, the new Terms apply; if you don’t agree, you can delete your account before then.</p>
        ),
    },
    {
        id: 'law',
        icon: Gavel,
        title: 'Governing law and disputes',
        content: (
            <p>These Terms are governed by {LEGAL.law}. Please write to us first so we can try to solve the problem. If it can’t be solved within 30 days, {LEGAL.courts} have exclusive jurisdiction,
                except where consumer protection law lets you bring a claim where you live.</p>
        ),
    },
    {
        id: 'grievance',
        icon: Mail,
        title: 'Contact and Grievance Officer',
        content: (
            <>
                <p>Questions about these Terms, complaints about content or accounts, and legal notices go to:</p>
                <div className="orw-contact-card">
                    <strong>Grievance Officer:</strong> {LEGAL.grievanceOfficer}<br />
                    <strong>Business:</strong> {LEGAL.operatorLine}<br />
                    <strong>Location:</strong> {LEGAL.addressLine}<br />
                    <strong>Email:</strong> {LEGAL.emails.map((e, i) => <React.Fragment key={e}>{i > 0 && ', '}<a href={`mailto:${e}`}>{e}</a></React.Fragment>)}<br />
                    <strong>Response:</strong> we acknowledge complaints within 24 hours and resolve them within 15 days
                </div>
            </>
        ),
    },
];

export default function Terms() {
    return (
        <PublicPageShell title="Terms of Service">
            <PageHero
                crumb="Terms of Service"
                eyebrow="Terms of Service"
                icon={Scale}
                title={<>Clear, fair <span className="orw-gloss-text">terms.</span></>}
                lead={<>The agreement between you and {LEGAL.operator} for using Oruinwan, written to be read. Questions: <a className="orw-link" style={{ fontSize: 'inherit' }} href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>.</>}
                meta={<span><CalendarDays size={14} aria-hidden="true" /> Last updated: {LEGAL.updated}</span>}
            />
            <DocLayout numbered sections={SECTIONS} tocLabel="Contents" />
        </PublicPageShell>
    );
}
