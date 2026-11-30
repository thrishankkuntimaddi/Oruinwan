import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Sparkles, Shield, Palette, Smartphone, CreditCard, Smile, ArrowRight, Github } from 'lucide-react';
import PublicPageShell from '../../components/layout/PublicPageShell';
import { PageHero, Block, Grid, Card, CTABand } from '../../components/public/PublicKit';
import BRAND from '../../shared/brand';
import AppLink from '../landing/AppLink';
import { REPO_URL } from '../landing/data';

// Real release notes, newest first. Add an entry with each release that changes what people
// see; keep dates and versions matching the GitHub release. No made-up posts or authors.

const POSTS = [
    {
        id: 'v3-12', tag: 'Design', color: '#c8a274', icon: Palette, version: '3.12', date: 'Nov 21, 2026',
        title: 'A second design: Unslop',
        excerpt: 'Settings → Appearance → Design now offers Unslop next to Glass: warm graphite, bronze accents and IBM Plex type, on every device. Glass stays the default, and you can now turn its background colour off.',
    },
    {
        id: 'v3-11', tag: 'Product', color: '#8ea6ff', icon: Smartphone, version: '3.11', date: 'Nov 14, 2026',
        title: 'Android home-screen widgets',
        excerpt: 'Four widgets for Android: recent chats, your tasks, live huddles, and quick actions that open straight to a new message, task, note or huddle.',
    },
    {
        id: 'v3-10', tag: 'Design', color: '#b59cff', icon: Palette, version: '3.10', date: 'Nov 14, 2026',
        title: 'Liquid Glass, everywhere',
        excerpt: 'A new look for the phone, tablet, desktop and website: frosted glass panes over a soft colour field, and on tablets a floating dock over side-by-side panes.',
    },
    {
        id: 'v3-9', tag: 'Security', color: '#5cc995', icon: Shield, version: '3.9', date: 'Nov 12, 2026',
        title: 'Private chats and a tighter product',
        excerpt: 'Private chats: one-to-one messages that only the two people’s devices can read, with safety numbers to check. We also limited how much Oruinwan AI can spend each day and hid unfinished areas behind switches.',
    },
    {
        id: 'v3-7', tag: 'Product', color: '#f29bb8', icon: CreditCard, version: '3.7', date: 'Nov 5, 2026',
        title: 'Oruinwan Pro, paid online',
        excerpt: 'Workspace owners can upgrade to Pro on the website with cards, UPI or net banking through Razorpay. One price per member, monthly or yearly, and cancelling is one click.',
    },
    {
        id: 'v3-5', tag: 'Product', color: '#c8a274', icon: Smile, version: '3.5', date: 'Nov 3, 2026',
        title: 'Stickers and GIFs',
        excerpt: 'Search GIFs, send stickers, and build your own sticker library, on web, desktop and phone. Later updates added cut-outs and AI-made stickers.',
    },
    {
        id: 'v3-1', tag: 'Product', color: '#8ea6ff', icon: Sparkles, version: '3.1', date: 'Oct 25, 2026',
        title: 'A refreshed phone app',
        excerpt: 'New conversation screens, a workspace drawer, slash commands and a quick AI window on the phone, and phones visiting the website get the same interface.',
    },
];

const TAGS = ['All', 'Product', 'Design', 'Security'];

export default function Blog() {
    const [active, setActive] = useState('All');
    const filtered = active === 'All' ? POSTS : POSTS.filter(p => p.tag === active);
    const [featured, ...rest] = filtered;
    const FeaturedIcon = featured?.icon;

    return (
        <PublicPageShell title="Blog">
            <PageHero
                crumb="Blog"
                eyebrow={`${BRAND.name} Blog`}
                icon={BookOpen}
                title={<>What’s new <span className="orw-gloss-text">in {BRAND.name}.</span></>}
                lead="Release notes for the bigger updates. Every release, with its full list of changes, is on GitHub."
                actions={
                    <a href={`${REPO_URL}/releases`} target="_blank" rel="noopener noreferrer" className="orw-btn orw-btn--ghost">
                        <Github size={16} aria-hidden="true" /> All releases
                    </a>
                }
            />

            <Block>
                <div role="group" aria-label="Filter posts by topic" data-reveal
                    style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 32 }}>
                    {TAGS.map(t => (
                        <button key={t} type="button" className="orw-prompt" aria-pressed={active === t} onClick={() => setActive(t)}>
                            {t}
                        </button>
                    ))}
                </div>

                <p className="orw-sr" aria-live="polite">{filtered.length} {filtered.length === 1 ? 'post' : 'posts'} shown</p>

                {featured && (
                    <article className="orw-glass" data-reveal
                        style={{ display: 'flex', flexWrap: 'wrap', gap: '24px 40px', padding: 'clamp(24px, 4vw, 44px)', marginBottom: 32 }}>
                        <span className="orw-card__icon" style={{ '--c': featured.color, width: 56, height: 56, margin: 0 }}>
                            <FeaturedIcon size={24} aria-hidden="true" />
                        </span>
                        <div style={{ flex: '1 1 280px', minWidth: 0 }}>
                            <div className="orw-row__meta" style={{ marginTop: 0, alignItems: 'center' }}>
                                <span className="orw-tag orw-tag--accent">Latest</span>
                                <span className="orw-tag">{featured.tag}</span>
                                <span className="orw-tag">Version {featured.version}</span>
                            </div>
                            <h2 className="orw-h2" style={{ fontSize: 'clamp(24px, 3vw, 34px)', marginTop: 18 }}>{featured.title}</h2>
                            <p className="orw-lead" style={{ maxWidth: 680 }}>{featured.excerpt}</p>
                            <p className="orw-hint" style={{ marginTop: 20 }}>{featured.date}</p>
                        </div>
                    </article>
                )}

                {rest.length > 0 && (
                    <Grid min={300}>
                        {rest.map(post => (
                            <Card key={post.id} icon={post.icon} color={post.color} title={post.title}
                                foot={<><span>{post.date}</span><span>Version {post.version}</span></>}>
                                <div className="orw-row__meta" style={{ order: -1, marginTop: 0, marginBottom: 14 }}>
                                    <span className="orw-tag">{post.tag}</span>
                                </div>
                                <p>{post.excerpt}</p>
                            </Card>
                        ))}
                    </Grid>
                )}

                {filtered.length === 0 && (
                    <p className="orw-lead" style={{ textAlign: 'center', margin: '48px auto' }}>No posts in this category yet.</p>
                )}
            </Block>

            <CTABand
                eyebrow="Try it"
                title="See it for yourself."
                lead={`${BRAND.name} is free for teams. Every update reaches the apps on their own.`}
                actions={
                    <>
                        <AppLink to="/login?mode=signup" className="orw-btn orw-btn--primary orw-btn--lg">
                            Get started free <ArrowRight size={16} aria-hidden="true" />
                        </AppLink>
                        <Link to="/features" className="orw-btn orw-btn--ghost orw-btn--lg">Explore features</Link>
                    </>
                }
            />
        </PublicPageShell>
    );
}
